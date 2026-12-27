-- Meeting of 24 Dec 2026: what people add can be removed, a mill purchase order can also be typed by hand, sizes can be added to it,
-- and the mill's invoices can be uploaded against it (the quantity on an invoice is added to "received").
-- Every removal writes the removed row into audit_log, so it can be looked up and typed back. The uploaded file itself is not kept there.
-- Removing is for the owner, administrators and approvers (the same people who could already remove a purchase order);
-- adding is for the roles that can upload.

-- ---------------------------------------------------------------- an order typed by hand has no file
alter table public.mill_po_uploads alter column file_name drop not null;
alter table public.mill_po_uploads alter column file_mime drop not null;
alter table public.mill_po_uploads alter column file_bytes drop not null;
alter table public.mill_po_uploads drop constraint if exists mill_po_uploads_read_by_check;
alter table public.mill_po_uploads add constraint mill_po_uploads_read_by_check check (read_by in ('rules', 'ai', 'manual'));

-- ---------------------------------------------------------------- the mill's invoices
create table if not exists public.mill_invoices (
  id           uuid primary key default gen_random_uuid(),
  po_no        text not null,          -- not a foreign key: orders typed in the sheet have no upload row
  invoice_no   text not null,
  invoice_date date,
  vehicle_no   text,
  total_kg     numeric(14, 2) not null default 0,
  items        jsonb not null default '[]',   -- [{line_id, thickness_mm, width_mm, length_mm, grade, kg}]: what it added to "received"
  file_name    text,
  file_mime    text,
  file_bytes   bytea,
  uploaded_by  uuid references public.staff (id),
  uploaded_at  timestamptz not null default now()
);
create unique index if not exists mill_invoices_once on public.mill_invoices (upper(po_no), upper(invoice_no));
alter table public.mill_invoices enable row level security;
revoke all on public.mill_invoices from anon, authenticated;
grant select on public.mill_invoices to authenticated;
drop policy if exists internal_read on public.mill_invoices;
create policy internal_read on public.mill_invoices for select to authenticated using ((select app.is_internal()));

-- who may do what, in one place. coalesce: a person with no staff record must never pass as "unknown"
create or replace function app.require_adder() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(app.my_role()::text, '') not in ('owner', 'admin', 'approver', 'accounts', 'sales', 'office') then raise exception 'Your role cannot add or change this'; end if;
end $$;
create or replace function app.require_remover() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(app.my_role()::text, '') not in ('owner', 'admin', 'approver') then raise exception 'Only the owner, an administrator or an approver can remove this'; end if;
end $$;
create or replace function app.log_change(p_action text, p_table text, p_id uuid, p_before jsonb, p_after jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (actor_type, actor_staff_id, action, table_name, record_id, before_data, after_data)
  values ('staff', app.my_staff_id(), p_action, p_table, p_id, p_before, p_after)
$$;
revoke all on function app.require_adder(), app.require_remover(), app.log_change(text, text, uuid, jsonb, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- save a purchase order, with or without a file
create or replace function public.save_mill_po(
  p_po_no text, p_entity text, p_mill text, p_po_date date, p_so_no text, p_file_name text, p_file_mime text, p_file_base64 text, p_read_by text, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_po text := upper(btrim(coalesce(p_po_no, '')));
  v_so text := nullif(left(btrim(coalesce(p_so_no, '')), 40), '');
  v_manual boolean := coalesce(p_file_base64, '') = '';
  v_had jsonb;
begin
  perform app.require_adder();
  if v_po = '' or length(v_po) > 60 then raise exception 'Type the PO number'; end if;
  if p_entity is null or p_entity not in ('SPF', 'SAI') then raise exception 'Choose the company'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 500 then raise exception 'Add at least one size line'; end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) as x(thickness_mm numeric, ordered_kg numeric)
              where coalesce(x.thickness_mm, 0) <= 0 or coalesce(x.ordered_kg, 0) <= 0) then
    raise exception 'Every line needs a thickness and a quantity';
  end if;
  if length(p_file_base64) > 8000000 then raise exception 'The file is too large'; end if;
  -- typing an order by hand never replaces one that is already there; uploading its file does
  if v_manual and exists (select 1 from public.mill_po_lines where upper(po_no) = v_po) then
    raise exception 'PO % is already in the list. Add sizes to it, or remove it first.', v_po;
  end if;

  select jsonb_agg(jsonb_build_object('g', l.grade_raw, 't', l.size_mm, 'w', l.width_mm, 'l', l.length_mm, 'r', l.received_kg)) into v_had
    from public.mill_po_lines l join public.mill_po_uploads u on u.id = l.upload_id where upper(u.po_no) = v_po and l.received_kg is not null;
  delete from public.mill_po_uploads where upper(po_no) = v_po;

  insert into public.mill_po_uploads (po_no, entity_code, mill_name, po_date, so_no, file_name, file_mime, file_bytes, read_by, uploaded_by)
  values (v_po, p_entity, left(btrim(coalesce(p_mill, '')), 120), p_po_date, v_so,
          case when v_manual then null else left(p_file_name, 200) end, case when v_manual then null else left(p_file_mime, 120) end,
          case when v_manual then null else decode(p_file_base64, 'base64') end,
          case when v_manual then 'manual' when p_read_by = 'ai' then 'ai' else 'rules' end, app.my_staff_id())
  returning id into v_id;

  insert into public.mill_po_lines (po_no, so_no, grade_raw, po_date_text, size_mm, width_mm, length_mm, rate_per_t, ordered_kg, received_kg, pending_kg, upload_id, source_tab, source_row)
  select v_po, v_so, nullif(left(btrim(coalesce(x.grade, '')), 90), ''), to_char(p_po_date, 'DD-Mon-YYYY'), x.thickness_mm, x.width_mm, x.length_mm, x.rate_per_t,
         x.ordered_kg, h.r, x.ordered_kg - coalesce(h.r, 0), v_id, 'upload', x.n
    from (select (t.ord)::int as n, (t.e->>'grade') as grade, (t.e->>'thickness_mm')::numeric as thickness_mm, (t.e->>'width_mm')::numeric as width_mm,
                 (t.e->>'length_mm')::numeric as length_mm, (t.e->>'rate_per_t')::numeric as rate_per_t, (t.e->>'ordered_kg')::numeric as ordered_kg
            from jsonb_array_elements(p_lines) with ordinality as t(e, ord)) x
    left join lateral (
      select (j->>'r')::numeric as r from jsonb_array_elements(coalesce(v_had, '[]'::jsonb)) j
       where (j->>'t')::numeric = x.thickness_mm and coalesce((j->>'w')::numeric, 0) = coalesce(x.width_mm, 0) and coalesce((j->>'l')::numeric, 0) = coalesce(x.length_mm, 0)
         and upper(coalesce(j->>'g', '')) = upper(btrim(coalesce(x.grade, ''))) limit 1) h on true;

  perform app.log_change(case when v_manual then 'mill_po_added' else 'mill_po_uploaded' end, 'mill_po_uploads', v_id, null,
          jsonb_build_object('po_no', v_po, 'company', p_entity, 'file', left(p_file_name, 200), 'lines', jsonb_array_length(p_lines)));
  return v_id;
end $$;

-- ---------------------------------------------------------------- one more size on an order already in the list
create or replace function public.add_mill_po_line(p_po_no text, p_grade text, p_thickness numeric, p_width numeric, p_length numeric, p_rate numeric, p_kg numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_like public.mill_po_lines%rowtype;
  v_id uuid;
begin
  perform app.require_adder();
  if coalesce(p_thickness, 0) <= 0 or coalesce(p_kg, 0) <= 0 then raise exception 'A size needs a thickness and a quantity'; end if;
  if p_thickness > 1000 or p_kg > 10000000 or coalesce(p_width, 1) <= 0 or coalesce(p_width, 1) > 99999 or coalesce(p_length, 1) <= 0 or coalesce(p_length, 1) > 999999
     or coalesce(p_rate, 0) < 0 or coalesce(p_rate, 0) > 100000000 then raise exception 'Those figures are not possible'; end if;
  select * into v_like from public.mill_po_lines where po_no = p_po_no order by source_row desc limit 1;
  if not found then raise exception 'No such purchase order'; end if;
  insert into public.mill_po_lines (po_no, so_no, grade_raw, po_date_text, so_date_text, size_mm, width_mm, length_mm, rate_per_t, ordered_kg, pending_kg, upload_id, source_tab, source_row)
  values (v_like.po_no, v_like.so_no, coalesce(nullif(left(btrim(coalesce(p_grade, '')), 90), ''), v_like.grade_raw), v_like.po_date_text, v_like.so_date_text,
          p_thickness, p_width, p_length, p_rate, p_kg, p_kg, v_like.upload_id, case when v_like.upload_id is null then 'manual' else 'upload' end, v_like.source_row + 1)
  returning id into v_id;
  perform app.log_change('mill_po_line_added', 'mill_po_lines', v_id, null, jsonb_build_object('po_no', v_like.po_no, 'thickness_mm', p_thickness, 'ordered_kg', p_kg));
  return v_id;
end $$;

-- ---------------------------------------------------------------- received: every order line, since the sheet's lines are not copied again
create or replace function public.set_mill_po_received(p_line uuid, p_kg numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_before numeric;
begin
  perform app.require_adder();
  if p_kg is not null and (p_kg < 0 or p_kg > 10000000) then raise exception 'That quantity is not possible'; end if;
  select received_kg into v_before from public.mill_po_lines where id = p_line for update;
  if not found then raise exception 'No such line'; end if;
  update public.mill_po_lines set received_kg = p_kg, pending_kg = ordered_kg - coalesce(p_kg, 0) where id = p_line;
  perform app.log_change('mill_po_received', 'mill_po_lines', p_line, jsonb_build_object('received_kg', v_before), jsonb_build_object('received_kg', p_kg));
end $$;

-- ---------------------------------------------------------------- remove a whole order (uploaded, typed, or from the sheet), with its invoices
create or replace function public.remove_mill_po(p_po_no text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_before jsonb;
begin
  perform app.require_remover();
  select jsonb_build_object('po_no', p_po_no,
           'lines', coalesce((select jsonb_agg(to_jsonb(l)) from public.mill_po_lines l where l.po_no = p_po_no), '[]'::jsonb),
           'orders', coalesce((select jsonb_agg(to_jsonb(u) - 'file_bytes') from public.mill_po_uploads u where upper(u.po_no) = upper(p_po_no)), '[]'::jsonb),
           'invoices', coalesce((select jsonb_agg(to_jsonb(i) - 'file_bytes') from public.mill_invoices i where upper(i.po_no) = upper(p_po_no)), '[]'::jsonb))
    into v_before;
  if v_before -> 'lines' = '[]'::jsonb and v_before -> 'orders' = '[]'::jsonb then raise exception 'No such purchase order'; end if;
  perform app.log_change('mill_po_removed', 'mill_po_lines', null, v_before);
  delete from public.mill_invoices where upper(po_no) = upper(p_po_no);
  delete from public.mill_po_uploads where upper(po_no) = upper(p_po_no);
  delete from public.mill_po_lines where po_no = p_po_no;
end $$;

create or replace function public.remove_mill_po_line(p_line uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.mill_po_lines%rowtype;
begin
  perform app.require_remover();
  select * into v from public.mill_po_lines where id = p_line for update;
  if not found then raise exception 'No such line'; end if;
  perform app.log_change('mill_po_line_removed', 'mill_po_lines', p_line, to_jsonb(v));
  delete from public.mill_po_lines where id = p_line;
  -- the last size gone: the order itself goes too
  if v.upload_id is not null and not exists (select 1 from public.mill_po_lines where upload_id = v.upload_id) then
    delete from public.mill_po_uploads where id = v.upload_id;
  end if;
end $$;

-- ---------------------------------------------------------------- the mill's invoice: kept with its file, its quantities added to "received"
create or replace function public.save_mill_invoice(
  p_po_no text, p_invoice_no text, p_invoice_date date, p_vehicle text, p_file_name text, p_file_mime text, p_file_base64 text, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_no text := upper(btrim(coalesce(p_invoice_no, '')));
  v_id uuid;
  v_item record;
  v_line public.mill_po_lines%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_total numeric := 0;
  v_file boolean := coalesce(p_file_base64, '') <> '';
begin
  perform app.require_adder();
  if v_no = '' or length(v_no) > 60 then raise exception 'Type the invoice number'; end if;
  if not exists (select 1 from public.mill_po_lines where po_no = p_po_no) then raise exception 'Choose the purchase order'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 500 then raise exception 'The quantities could not be read'; end if;
  if length(p_file_base64) > 8000000 then raise exception 'The file is too large'; end if;
  if exists (select 1 from public.mill_invoices where upper(po_no) = upper(p_po_no) and upper(invoice_no) = v_no) then
    raise exception 'Invoice % is already entered for this order. Remove it first to enter it again.', v_no;
  end if;
  for v_item in select * from jsonb_to_recordset(p_items) as x(line_id uuid, kg numeric) loop
    if coalesce(v_item.kg, 0) = 0 then continue; end if;
    if v_item.kg < 0 or v_item.kg > 10000000 then raise exception 'That quantity is not possible'; end if;
    select * into v_line from public.mill_po_lines where id = v_item.line_id and po_no = p_po_no for update;
    if not found then raise exception 'A size on this invoice is not on the chosen order'; end if;
    update public.mill_po_lines set received_kg = coalesce(received_kg, 0) + v_item.kg, pending_kg = ordered_kg - coalesce(received_kg, 0) - v_item.kg where id = v_line.id;
    v_items := v_items || jsonb_build_object('line_id', v_line.id, 'thickness_mm', v_line.size_mm, 'width_mm', v_line.width_mm, 'length_mm', v_line.length_mm, 'grade', v_line.grade_raw, 'kg', v_item.kg);
    v_total := v_total + v_item.kg;
  end loop;
  if not v_file and v_total = 0 then raise exception 'Attach the invoice or type a quantity'; end if;
  insert into public.mill_invoices (po_no, invoice_no, invoice_date, vehicle_no, total_kg, items, file_name, file_mime, file_bytes, uploaded_by)
  values (p_po_no, v_no, p_invoice_date, nullif(left(upper(btrim(coalesce(p_vehicle, ''))), 30), ''), v_total, v_items,
          case when v_file then left(p_file_name, 200) end, case when v_file then left(p_file_mime, 120) end, case when v_file then decode(p_file_base64, 'base64') end, app.my_staff_id())
  returning id into v_id;
  perform app.log_change('mill_invoice_added', 'mill_invoices', v_id, null, jsonb_build_object('po_no', p_po_no, 'invoice_no', v_no, 'kg', v_total));
  return v_id;
end $$;

create or replace function public.remove_mill_invoice(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v public.mill_invoices%rowtype;
  v_item record;
  v_line uuid;
begin
  perform app.require_remover();
  select * into v from public.mill_invoices where id = p_id for update;
  if not found then raise exception 'No such invoice'; end if;
  for v_item in select * from jsonb_to_recordset(v.items) as x(line_id uuid, thickness_mm numeric, width_mm numeric, length_mm numeric, grade text, kg numeric) loop
    -- the same line, or the line of the same size if the order was uploaded again since
    select id into v_line from public.mill_po_lines l
     where l.po_no = v.po_no and (l.id = v_item.line_id or (l.size_mm = v_item.thickness_mm and coalesce(l.width_mm, 0) = coalesce(v_item.width_mm, 0)
            and coalesce(l.length_mm, 0) = coalesce(v_item.length_mm, 0) and upper(coalesce(l.grade_raw, '')) = upper(coalesce(v_item.grade, ''))))
     order by (l.id = v_item.line_id) desc limit 1;
    if v_line is not null then
      update public.mill_po_lines set received_kg = nullif(greatest(coalesce(received_kg, 0) - v_item.kg, 0), 0),
             pending_kg = ordered_kg - greatest(coalesce(received_kg, 0) - v_item.kg, 0) where id = v_line;
    end if;
  end loop;
  perform app.log_change('mill_invoice_removed', 'mill_invoices', p_id, to_jsonb(v) - 'file_bytes');
  delete from public.mill_invoices where id = p_id;
end $$;

-- ---------------------------------------------------------------- vehicle weights, GSTR-2B uploads, market follow-ups, documents
create or replace function public.remove_vehicle_weight(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform app.require_remover();
  select to_jsonb(w) into v_before from public.vehicle_weight_log w where w.id = p_id;
  if v_before is null then raise exception 'No such entry'; end if;
  perform app.log_change('vehicle_weight_removed', 'vehicle_weight_log', p_id, v_before);
  delete from public.vehicle_weight_log where id = p_id;
end $$;

create or replace function public.remove_gst_return(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform app.require_remover();
  select to_jsonb(f) - 'file_bytes' into v_before from public.gst_return_files f where f.id = p_id;
  if v_before is null then raise exception 'No such upload'; end if;
  perform app.log_change('gst_return_removed', 'gst_return_files', p_id, v_before);
  delete from public.gst_return_files where id = p_id;  -- its rows go with it (on delete cascade)
end $$;

-- the company goes back to what its latest remaining entry said
create or replace function public.remove_market_note(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.market_notes%rowtype;
begin
  select * into v from public.market_notes where id = p_id;
  if not found then raise exception 'No such entry'; end if;
  if not (app.is_admin() or coalesce(app.is_internal() and v.staff_id = app.my_staff_id(), false)) then
    raise exception 'Only the person who wrote it, or an administrator, can remove it';
  end if;
  perform app.log_change('market_note_removed', 'market_notes', p_id, to_jsonb(v));
  delete from public.market_notes where id = p_id;
  update public.market_companies c
     set status = coalesce((select n.status from public.market_notes n where n.company_id = c.id order by n.created_at desc limit 1), 'not_contacted'),
         next_date = (select n.next_date from public.market_notes n where n.company_id = c.id order by n.created_at desc limit 1),
         updated_at = now()
   where c.id = v.company_id;
end $$;

-- A document is taken off every screen, not destroyed: its reading and any confirm / reject record are kept (those records cannot be
-- deleted by design). One that stock, an order or an invoice was made from stays: remove that first.
alter table public.documents add column if not exists removed_at timestamptz, add column if not exists removed_by uuid references public.staff (id);
drop policy if exists documents_read on public.documents;
create policy documents_read on public.documents for select to authenticated using (removed_at is null and (select app.can_read_documents()));

-- uploading the same file again after removing it is a fresh start, not a "copy" of something no one can open
create or replace function app.documents_flag_duplicate()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.sha256 is not null and new.duplicate_of is null then
    select d.id into new.duplicate_of
      from public.documents d
     where d.sha256 = new.sha256 and d.id <> new.id and d.duplicate_of is null and d.removed_at is null
     order by d.created_at limit 1;
  end if;
  return new;
end $$;

create or replace function public.remove_document(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v public.documents%rowtype;
begin
  perform app.require_remover();
  select * into v from public.documents where id = p_id and removed_at is null for update;
  if not found then raise exception 'No such document'; end if;
  if exists (select 1 from public.drafts where document_id = p_id and status = 'promoted')
     or exists (select 1 from public.stock_movements where source_document_id = p_id)
     or exists (select 1 from public.purchase_invoices where invoice_document_id = p_id or packing_list_document_id = p_id)
     or exists (select 1 from public.orders where po_document_id = p_id)
     or exists (select 1 from public.dispatches where slip_document_id = p_id)
     or exists (select 1 from public.certificates where document_id = p_id)
     or exists (select 1 from public.gst_return_files where document_id = p_id)
     or exists (select 1 from public.count_lines where photo_document_id = p_id) then
    raise exception 'Stock or another record was made from this document, so it stays';
  end if;
  update public.drafts set status = 'dismissed' where document_id = p_id and status = 'open';
  update public.documents set duplicate_of = null where duplicate_of = p_id;
  update public.documents set removed_at = now(), removed_by = app.my_staff_id() where id = p_id;
  perform app.log_change('document_removed', 'documents', p_id, to_jsonb(v) - 'extracted');
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'save_mill_po(text, text, text, date, text, text, text, text, text, jsonb)', 'add_mill_po_line(text, text, numeric, numeric, numeric, numeric, numeric)',
    'set_mill_po_received(uuid, numeric)', 'remove_mill_po(text)', 'remove_mill_po_line(uuid)',
    'save_mill_invoice(text, text, date, text, text, text, text, jsonb)', 'remove_mill_invoice(uuid)', 'remove_vehicle_weight(uuid)',
    'remove_gst_return(uuid)', 'remove_market_note(uuid)', 'remove_document(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
