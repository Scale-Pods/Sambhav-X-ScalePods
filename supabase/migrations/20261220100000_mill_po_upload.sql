-- Purchase orders to the mill can be uploaded (Word, Excel, PDF or a picture). Each upload keeps the original file; its size lines sit in
-- mill_po_lines beside the ones copied from the WB1 sheet, so the Mill orders page and the forecast see both. "Received" is typed per line,
-- as it is in the sheet: the mill's dispatch mails do not carry our PO number.

create table if not exists public.mill_po_uploads (
  id           uuid primary key default gen_random_uuid(),
  po_no        text not null,
  entity_code  text not null check (entity_code in ('SPF', 'SAI')),
  mill_name    text,
  po_date      date,
  so_no        text,
  file_name    text not null,
  file_mime    text not null,
  file_bytes   bytea not null,
  read_by      text not null default 'rules' check (read_by in ('rules', 'ai')),
  uploaded_by  uuid references public.staff (id),
  uploaded_at  timestamptz not null default now()
);
create unique index if not exists mill_po_uploads_po on public.mill_po_uploads (upper(po_no));
alter table public.mill_po_uploads enable row level security;
grant select on public.mill_po_uploads to authenticated;
create policy internal_read on public.mill_po_uploads for select to authenticated using ((select app.is_internal()));

alter table public.mill_po_lines
  add column if not exists upload_id uuid references public.mill_po_uploads (id) on delete cascade,
  add column if not exists width_mm numeric(8, 2),
  add column if not exists length_mm numeric(9, 2),
  add column if not exists rate_per_t numeric(12, 2);
create index if not exists mill_po_lines_upload on public.mill_po_lines (upload_id);

-- Sai's GSTIN, as printed on its own purchase orders
update public.entities set gstin = '27ADLFS6197C1ZN' where code = 'SAI' and coalesce(gstin, '') = '';

create or replace function public.save_mill_po(
  p_po_no text, p_entity text, p_mill text, p_po_date date, p_so_no text, p_file_name text, p_file_mime text, p_file_base64 text, p_read_by text, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_po text := upper(btrim(coalesce(p_po_no, '')));
  v_so text := nullif(left(btrim(coalesce(p_so_no, '')), 40), '');
  v_had jsonb;
begin
  if coalesce(app.my_role()::text, '') not in ('owner', 'admin', 'approver', 'accounts', 'sales', 'office') then raise exception 'Your role cannot upload purchase orders'; end if;
  if v_po = '' or length(v_po) > 60 then raise exception 'Type the PO number'; end if;
  if p_entity not in ('SPF', 'SAI') then raise exception 'Choose the company'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 500 then raise exception 'Add at least one size line'; end if;
  if exists (select 1 from jsonb_to_recordset(p_lines) as x(thickness_mm numeric, ordered_kg numeric)
              where coalesce(x.thickness_mm, 0) <= 0 or coalesce(x.ordered_kg, 0) <= 0) then
    raise exception 'Every line needs a thickness and a quantity';
  end if;
  if length(p_file_base64) > 8000000 then raise exception 'The file is too large'; end if;

  -- uploading a PO again replaces it; what was already marked received stays with the same size
  select jsonb_agg(jsonb_build_object('g', l.grade_raw, 't', l.size_mm, 'w', l.width_mm, 'l', l.length_mm, 'r', l.received_kg)) into v_had
    from public.mill_po_lines l join public.mill_po_uploads u on u.id = l.upload_id where upper(u.po_no) = v_po and l.received_kg is not null;
  delete from public.mill_po_uploads where upper(po_no) = v_po;

  insert into public.mill_po_uploads (po_no, entity_code, mill_name, po_date, so_no, file_name, file_mime, file_bytes, read_by, uploaded_by)
  values (v_po, p_entity, left(btrim(coalesce(p_mill, '')), 120), p_po_date, v_so, left(p_file_name, 200), left(p_file_mime, 120), decode(p_file_base64, 'base64'),
          case when p_read_by = 'ai' then 'ai' else 'rules' end, app.my_staff_id())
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

  insert into public.audit_log (actor_type, actor_staff_id, action, table_name, record_id, after_data)
  values ('staff', app.my_staff_id(), 'mill_po_uploaded', 'mill_po_uploads', v_id,
          jsonb_build_object('po_no', v_po, 'company', p_entity, 'file', left(p_file_name, 200), 'lines', jsonb_array_length(p_lines)));
  return v_id;
end $$;

-- only uploaded lines can be changed here; the lines copied from the sheet stay as the sheet has them
create or replace function public.set_mill_po_received(p_line uuid, p_kg numeric)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_before numeric;
begin
  if coalesce(app.my_role()::text, '') not in ('owner', 'admin', 'approver', 'accounts', 'sales', 'office') then raise exception 'Your role cannot change purchase orders'; end if;
  if p_kg is not null and (p_kg < 0 or p_kg > 10000000) then raise exception 'That quantity is not possible'; end if;
  select received_kg into v_before from public.mill_po_lines where id = p_line and upload_id is not null for update;
  if not found then raise exception 'This line cannot be changed'; end if;
  update public.mill_po_lines set received_kg = p_kg, pending_kg = ordered_kg - coalesce(p_kg, 0) where id = p_line;
  insert into public.audit_log (actor_type, actor_staff_id, action, table_name, record_id, before_data, after_data)
  values ('staff', app.my_staff_id(), 'mill_po_received', 'mill_po_lines', p_line, jsonb_build_object('received_kg', v_before), jsonb_build_object('received_kg', p_kg));
end $$;

create or replace function public.set_mill_po_so(p_upload uuid, p_so text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_so text := nullif(left(btrim(coalesce(p_so, '')), 40), '');
begin
  if coalesce(app.my_role()::text, '') not in ('owner', 'admin', 'approver', 'accounts', 'sales', 'office') then raise exception 'Your role cannot change purchase orders'; end if;
  update public.mill_po_uploads set so_no = v_so where id = p_upload;
  if not found then raise exception 'No such purchase order'; end if;
  update public.mill_po_lines set so_no = v_so where upload_id = p_upload;
end $$;

create or replace function public.delete_mill_po(p_upload uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v record;
begin
  if coalesce(app.my_role()::text, '') not in ('owner', 'admin', 'approver') then raise exception 'Only the owner, an administrator or an approver can remove a purchase order'; end if;
  select po_no, entity_code, file_name into v from public.mill_po_uploads where id = p_upload;
  if not found then raise exception 'No such purchase order'; end if;
  insert into public.audit_log (actor_type, actor_staff_id, action, table_name, record_id, before_data)
  values ('staff', app.my_staff_id(), 'mill_po_removed', 'mill_po_uploads', p_upload, to_jsonb(v));
  delete from public.mill_po_uploads where id = p_upload;
end $$;

revoke all on function public.save_mill_po(text, text, text, date, text, text, text, text, text, jsonb) from public, anon;
revoke all on function public.set_mill_po_received(uuid, numeric) from public, anon;
revoke all on function public.set_mill_po_so(uuid, text) from public, anon;
revoke all on function public.delete_mill_po(uuid) from public, anon;
grant execute on function public.save_mill_po(text, text, text, date, text, text, text, text, text, jsonb) to authenticated;
grant execute on function public.set_mill_po_received(uuid, numeric) to authenticated;
grant execute on function public.set_mill_po_so(uuid, text) to authenticated;
grant execute on function public.delete_mill_po(uuid) to authenticated;
