-- A customer PO and the invoice can be attached to any order, one from the sheet or one typed into the app.
-- An order is named by its order_key (number and customer), which stays the same when the sheet is copied again.

create table if not exists public.order_files (
  id          uuid primary key default gen_random_uuid(),
  order_key   text not null,
  order_no    text not null,
  kind        text not null check (kind in ('po', 'invoice')),
  file_name   text not null,
  file_mime   text not null,
  file_bytes  bytea not null,
  created_by  uuid references public.staff (id),
  created_at  timestamptz not null default now()
);
create index if not exists order_files_key on public.order_files (order_key);
alter table public.order_files enable row level security;
revoke all on public.order_files from anon, authenticated;
grant select on public.order_files to authenticated;
drop policy if exists internal_read on public.order_files;
create policy internal_read on public.order_files for select to authenticated using ((select app.is_internal()));

create or replace function public.add_order_file(p_order_key text, p_kind text, p_file_name text, p_file_mime text, p_file_base64 text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_no text;
  v_id uuid;
begin
  perform app.require_adder();
  if p_kind is null or p_kind not in ('po', 'invoice') then raise exception 'Choose PO or invoice'; end if;
  select order_no into v_no from public.v_orders_all where order_key = p_order_key limit 1;
  if v_no is null then raise exception 'No such order'; end if;
  if coalesce(p_file_base64, '') = '' or coalesce(btrim(p_file_name), '') = '' then raise exception 'Choose a file'; end if;
  if length(p_file_base64) > 8000000 then raise exception 'The file is too large'; end if;
  insert into public.order_files (order_key, order_no, kind, file_name, file_mime, file_bytes, created_by)
  values (p_order_key, v_no, p_kind, left(p_file_name, 200), left(p_file_mime, 120), decode(p_file_base64, 'base64'), app.my_staff_id())
  returning id into v_id;
  perform app.log_change('order_file_added', 'order_files', v_id, null, jsonb_build_object('order_no', v_no, 'kind', p_kind, 'file', left(p_file_name, 200)));
  return v_id;
end $$;

create or replace function public.remove_order_file(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform app.require_remover();
  select to_jsonb(f) - 'file_bytes' into v_before from public.order_files f where f.id = p_id;
  if v_before is null then raise exception 'No such file'; end if;
  perform app.log_change('order_file_removed', 'order_files', p_id, v_before);
  delete from public.order_files where id = p_id;
end $$;

drop trigger if exists undo_capture on public.order_files;
create trigger undo_capture after insert or update or delete on public.order_files for each row
  when (current_setting('app.undo_batch', true) is not null and current_setting('app.undo_batch', true) <> '') execute function app.capture_undo();

create or replace function public.remove_with_undo(p_kind text, p_id text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid := gen_random_uuid();
  v_part text[];
begin
  delete from app.undo_log where at < now() - interval '1 hour';
  perform set_config('app.undo_batch', v_batch::text, true);
  case p_kind
    when 'mill_po' then perform public.remove_mill_po(p_id);
    when 'mill_line' then perform public.remove_mill_po_line(p_id::uuid);
    when 'mill_invoice' then perform public.remove_mill_invoice(p_id::uuid);
    when 'weight' then perform public.remove_vehicle_weight(p_id::uuid);
    when 'gst' then perform public.remove_gst_return(p_id::uuid);
    when 'market_note' then perform public.remove_market_note(p_id::uuid);
    when 'document' then perform public.remove_document(p_id::uuid);
    when 'pay_entry' then perform public.remove_pay_entry(p_id::uuid);
    when 'pay_payment' then perform public.remove_pay_payment(p_id::uuid);
    when 'app_order' then perform public.remove_app_order(p_id::uuid);
    when 'order_file' then perform public.remove_order_file(p_id::uuid);
    when 'pay_row' then
      v_part := string_to_array(p_id, '|');   -- kind | row | doc | what it was
      perform public.hide_pay_row(v_part[1], v_part[2], v_part[3], array_to_string(v_part[4:], '|'));
    else raise exception 'Nothing to remove';
  end case;
  perform set_config('app.undo_batch', '', true);
  return v_batch;
end $$;

do $$
declare f text;
begin
  foreach f in array array['add_order_file(text, text, text, text, text)', 'remove_order_file(uuid)', 'remove_with_undo(text, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
