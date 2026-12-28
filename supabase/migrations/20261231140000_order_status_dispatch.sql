-- Orders: a status set by hand (open, complete or closed), and dispatch details with a screenshot, on any order, whether it came
-- from the sheet or was typed into the app. Both are kept in the app only; the Google Sheets are never written to.
-- An order with no hand-set status keeps following its ticks, as before.

create table if not exists public.order_hand_status (
  id        uuid not null default gen_random_uuid(),
  order_key text primary key,
  order_no  text not null,
  status    text not null check (status in ('Open', 'Complete', 'Closed')),
  set_by    uuid references public.staff (id),
  set_at    timestamptz not null default now()
);

create table if not exists public.order_dispatches (
  id            uuid primary key default gen_random_uuid(),
  order_key     text not null,
  order_no      text not null,
  dispatch_date date not null,
  vehicle_no    text,
  transporter   text,
  lr_no         text,
  note          text,
  created_by    uuid references public.staff (id),
  created_at    timestamptz not null default now()
);
create index if not exists order_dispatches_key on public.order_dispatches (order_key);

do $$
declare t text;
begin
  foreach t in array array['order_hand_status', 'order_dispatches'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists internal_read on public.%I', t);
    execute format('create policy internal_read on public.%I for select to authenticated using ((select app.is_internal()))', t);
  end loop;
end $$;

-- a file can be a dispatch screenshot or some other paper, and can belong to one dispatch
alter table public.order_files add column if not exists dispatch_id uuid references public.order_dispatches (id) on delete cascade;
alter table public.order_files drop constraint if exists order_files_kind_check;
alter table public.order_files add constraint order_files_kind_check check (kind in ('po', 'invoice', 'dispatch', 'other'));

-- ---------------------------------------------------------------- the order list: the hand-set status, and vehicles typed with a dispatch
-- Same columns as before; ticks_status and status_by_hand are added at the end.
create or replace view public.v_orders_all with (security_invoker = true) as
  with o as (
    select s.order_no, s.order_no_num, s.company, s.salesperson, s.po_no, s.client, s.delivery_location, s.order_date, s.etd, s.entered_at, s.po_url,
           s.lines, s.done_lines, s.status, s.grades, s.material, s.transporters, s.vehicles, s.has_testing, null::uuid as app_order_id, s.order_key
      from app.v_orders_store s
     where (select app.is_internal())
    union all
    select o.order_no, null::integer, o.company, o.salesperson, o.po_no, o.client, o.delivery_location, o.order_date, o.etd,
           (o.created_at at time zone 'Asia/Kolkata'),
           case when o.file_name is not null then '/api/orders/file/' || o.id end,
           count(*), count(*) filter (where l.done),
           case when bool_and(l.done) then 'Complete' else 'Open' end,
           string_agg(distinct l.grade, ', '), string_agg(distinct l.material, ' + '), o.transporter, o.vehicle_no,
           bool_or(o.third_party_testing is not null and upper(o.third_party_testing) not in ('NO', 'NA', 'N/A')),
           o.id, o.order_no
      from public.app_orders o join public.app_order_lines l on l.order_id = o.id
     where (select app.is_internal())
     group by o.id
  ), d as (
    select order_key, string_agg(distinct transporter, ', ') as transporters, string_agg(distinct vehicle_no, ', ') as vehicles
      from public.order_dispatches group by order_key
  )
  select o.order_no, o.order_no_num, o.company, o.salesperson, o.po_no, o.client, o.delivery_location, o.order_date, o.etd, o.entered_at, o.po_url,
         o.lines, o.done_lines, coalesce(h.status, o.status) as status, o.grades, o.material,
         case when d.transporters is null then o.transporters
              when o.transporters is null or upper(btrim(o.transporters)) in ('NA', 'N/A', 'NO', 'NIL', 'PENDING', '-') then d.transporters
              when position(upper(d.transporters) in upper(o.transporters)) > 0 then o.transporters
              else o.transporters || ', ' || d.transporters end as transporters,
         case when d.vehicles is null then o.vehicles
              when o.vehicles is null or upper(btrim(o.vehicles)) in ('NA', 'N/A', 'NO', 'NIL', 'PENDING', '-') then d.vehicles
              when position(upper(d.vehicles) in upper(o.vehicles)) > 0 then o.vehicles
              else o.vehicles || ', ' || d.vehicles end as vehicles,
         o.has_testing, o.app_order_id, o.order_key,
         o.status as ticks_status, (h.status is not null) as status_by_hand
    from o
    left join public.order_hand_status h on h.order_key = o.order_key
    left join d on d.order_key = o.order_key;

create or replace view public.v_orders with (security_invoker = true) as
  select * from public.v_orders_all a
   where not exists (select 1 from public.pay_hidden h where h.kind = 'order' and h.row_key = a.order_key);

-- ---------------------------------------------------------------- set the status, record a dispatch, attach a file
-- p_status '' goes back to following the ticks. Returns what was set by hand before ('' if nothing), for Undo.
create or replace function public.set_order_status(p_order_key text, p_status text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_status text := coalesce(p_status, '');
  v_no text;
  v_before text;
  v_id uuid;
begin
  perform app.require_adder();
  if v_status not in ('', 'Open', 'Complete', 'Closed') then raise exception 'Choose open, complete or closed'; end if;
  select order_no into v_no from public.v_orders_all where order_key = p_order_key limit 1;
  if v_no is null then raise exception 'No such order'; end if;
  select status, id into v_before, v_id from public.order_hand_status where order_key = p_order_key for update;
  if v_status = '' then
    delete from public.order_hand_status where order_key = p_order_key;
  else
    insert into public.order_hand_status (order_key, order_no, status, set_by)
    values (p_order_key, v_no, v_status, app.my_staff_id())
    on conflict (order_key) do update set status = excluded.status, set_by = excluded.set_by, set_at = now()
    returning id into v_id;
  end if;
  perform app.log_change('order_status', 'order_hand_status', v_id, jsonb_build_object('order_no', v_no, 'status', v_before), jsonb_build_object('order_no', v_no, 'status', nullif(v_status, '')));
  return coalesce(v_before, '');
end $$;

create or replace function public.save_order_dispatch(p_order_key text, p jsonb, p_file_name text, p_file_mime text, p_file_base64 text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_no text;
  v_date date := nullif(p ->> 'dispatch_date', '')::date;
  v_vehicle text := nullif(left(upper(btrim(coalesce(p ->> 'vehicle_no', ''))), 80), '');
  v_transporter text := nullif(left(btrim(coalesce(p ->> 'transporter', '')), 120), '');
  v_lr text := nullif(left(btrim(coalesce(p ->> 'lr_no', '')), 60), '');
  v_note text := nullif(left(btrim(coalesce(p ->> 'note', '')), 500), '');
  v_file boolean := coalesce(p_file_base64, '') <> '';
  v_id uuid;
begin
  perform app.require_adder();
  select order_no into v_no from public.v_orders_all where order_key = p_order_key limit 1;
  if v_no is null then raise exception 'No such order'; end if;
  if v_date is null or v_date < date '2012-01-01' or v_date > current_date + 31 then raise exception 'Check the dispatch date'; end if;
  if v_vehicle is null and v_transporter is null and v_lr is null and v_note is null and not v_file then
    raise exception 'Type the dispatch details or attach the screenshot';
  end if;
  if length(p_file_base64) > 8000000 then raise exception 'The file is too large'; end if;
  insert into public.order_dispatches (order_key, order_no, dispatch_date, vehicle_no, transporter, lr_no, note, created_by)
  values (p_order_key, v_no, v_date, v_vehicle, v_transporter, v_lr, v_note, app.my_staff_id())
  returning id into v_id;
  if v_file then
    insert into public.order_files (order_key, order_no, kind, file_name, file_mime, file_bytes, created_by, dispatch_id)
    values (p_order_key, v_no, 'dispatch', left(coalesce(nullif(btrim(p_file_name), ''), 'screenshot'), 200), left(p_file_mime, 120), decode(p_file_base64, 'base64'), app.my_staff_id(), v_id);
  end if;
  perform app.log_change('order_dispatch_added', 'order_dispatches', v_id, null, p || jsonb_build_object('order_no', v_no, 'file', v_file));
  return v_id;
end $$;

create or replace function public.remove_order_dispatch(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform app.require_remover();
  select to_jsonb(d) into v_before from public.order_dispatches d where d.id = p_id;
  if v_before is null then raise exception 'No such dispatch'; end if;
  perform app.log_change('order_dispatch_removed', 'order_dispatches', p_id, v_before);
  delete from public.order_dispatches where id = p_id;   -- its screenshot goes with it
end $$;

create or replace function public.add_order_file(p_order_key text, p_kind text, p_file_name text, p_file_mime text, p_file_base64 text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_no text;
  v_id uuid;
begin
  perform app.require_adder();
  if p_kind is null or p_kind not in ('po', 'invoice', 'dispatch', 'other') then raise exception 'Choose the type of file'; end if;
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

-- ---------------------------------------------------------------- remove and undo cover dispatches
drop trigger if exists undo_capture on public.order_dispatches;
create trigger undo_capture after insert or update or delete on public.order_dispatches for each row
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
    when 'order_dispatch' then perform public.remove_order_dispatch(p_id::uuid);
    when 'pay_row' then
      v_part := string_to_array(p_id, '|');   -- kind | row | doc | what it was
      perform public.hide_pay_row(v_part[1], v_part[2], v_part[3], array_to_string(v_part[4:], '|'));
    else raise exception 'Nothing to remove';
  end case;
  perform set_config('app.undo_batch', '', true);
  return v_batch;
end $$;

create or replace function public.undo_remove(p_batch uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_cols text;
  v_n integer := 0;
begin
  perform app.require_adder();
  perform set_config('app.undo_batch', '', true);
  for r in
    select * from app.undo_log where batch = p_batch and staff_id = app.my_staff_id() and at > now() - interval '2 minutes'
    -- deleted rows come back first (an order before its sizes), then changed rows, then rows the removal had added are taken out
    order by case op when 'delete' then 0 when 'update' then 1 else 2 end,
             case when op = 'delete' and tbl in ('public.mill_po_uploads', 'public.gst_return_files', 'public.pay_entries', 'public.app_orders', 'public.order_dispatches') then 0 else 1 end,
             case when op = 'delete' then seq else -seq end
  loop
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
      from information_schema.columns where format('%I.%I', table_schema, table_name) = r.tbl and is_generated = 'NEVER';
    if r.op = 'delete' then
      execute format('insert into %s (%s) overriding system value select %s from jsonb_populate_record(null::%s, $1)', r.tbl, v_cols, v_cols, r.tbl) using r.data;
    elsif r.op = 'update' then
      execute format('update %s set (%s) = (select %s from jsonb_populate_record(null::%s, $1)) where id = ($1 ->> ''id'')::uuid', r.tbl, v_cols, v_cols, r.tbl) using r.data;
    else
      execute format('delete from %s where id = ($1 ->> ''id'')::uuid', r.tbl) using r.data;
    end if;
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'It is too late to undo this'; end if;
  delete from app.undo_log where batch = p_batch;
  perform app.log_change('removal_undone', 'undo', p_batch, null, jsonb_build_object('rows', v_n));
end $$;

do $$
declare f text;
begin
  foreach f in array array['set_order_status(text, text)', 'save_order_dispatch(text, jsonb, text, text, text)', 'remove_order_dispatch(uuid)',
                           'add_order_file(text, text, text, text, text)', 'remove_with_undo(text, text)', 'undo_remove(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
