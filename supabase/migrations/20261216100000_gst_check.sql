-- GST check: every uploaded GSTR-2B is kept month by month, with its rows and the original file. Matching against Tally is worked out
-- when the page is read, so nothing about it is stored here. Re-uploading a month replaces it.

alter table public.gst_return_files
  add column if not exists period_to date,
  add column if not exists gstin text,
  add column if not exists file_name text,
  add column if not exists file_bytes bytea,
  add column if not exists generated_on date,
  add column if not exists invoice_count integer not null default 0;

alter table public.gst_return_lines
  add column if not exists section text not null default 'B2B',
  add column if not exists doc_type text not null default 'invoice' check (doc_type in ('invoice', 'credit_note', 'debit_note')),
  add column if not exists invoice_value numeric(16, 2),
  add column if not exists cess numeric(16, 2),
  add column if not exists place_of_supply text,
  add column if not exists reverse_charge boolean,
  add column if not exists itc_available boolean,
  add column if not exists reason text,
  add column if not exists filing_date date;

-- the file says which company it belongs to by its GSTIN
update public.entities set gstin = '27ACOFS1064L1ZN' where code = 'SPF' and coalesce(gstin, '') = '';

create or replace function public.save_gst_return(
  p_entity uuid, p_period date, p_period_to date, p_gstin text, p_file_name text, p_file_base64 text, p_generated_on date, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_count integer;
begin
  if coalesce(app.my_role()::text, '') not in ('owner', 'admin', 'approver', 'accounts') then
    raise exception 'Only the owner, an administrator, an approver or accounts can upload a GST return';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 20000 then raise exception 'The file has too many rows'; end if;
  if length(p_file_base64) > 8000000 then raise exception 'The file is too large'; end if;
  if not exists (select 1 from public.entities where id = p_entity) then raise exception 'Unknown company'; end if;
  v_count := jsonb_array_length(p_lines);

  delete from public.gst_return_files where entity_id = p_entity and return_type = 'GSTR-2B' and period = p_period;
  insert into public.gst_return_files (entity_id, return_type, period, period_to, gstin, file_name, file_bytes, generated_on, invoice_count, uploaded_by)
  values (p_entity, 'GSTR-2B', p_period, p_period_to, p_gstin, left(p_file_name, 200), decode(p_file_base64, 'base64'), p_generated_on, v_count, app.my_staff_id())
  returning id into v_id;

  insert into public.gst_return_lines (file_id, section, doc_type, counterparty_gstin, counterparty_name, invoice_no, invoice_date, invoice_value,
    taxable_value, igst, cgst, sgst, cess, place_of_supply, reverse_charge, itc_available, reason, filing_date)
  select v_id, x.section, x.doc_type, x.counterparty_gstin, x.counterparty_name, x.invoice_no, x.invoice_date, x.invoice_value,
    x.taxable_value, x.igst, x.cgst, x.sgst, x.cess, x.place_of_supply, x.reverse_charge, x.itc_available, x.reason, x.filing_date
  from jsonb_to_recordset(p_lines) as x(section text, doc_type text, counterparty_gstin text, counterparty_name text, invoice_no text, invoice_date date,
    invoice_value numeric, taxable_value numeric, igst numeric, cgst numeric, sgst numeric, cess numeric, place_of_supply text, reverse_charge boolean,
    itc_available boolean, reason text, filing_date date);

  insert into public.audit_log (actor_type, actor_staff_id, action, table_name, record_id, after_data)
  values ('staff', app.my_staff_id(), 'gst_return_uploaded', 'gst_return_files', v_id,
    jsonb_build_object('period', p_period, 'file', left(p_file_name, 200), 'rows', v_count));
  return v_id;
end $$;

revoke all on function public.save_gst_return(uuid, date, date, text, text, text, date, jsonb) from public, anon;
grant execute on function public.save_gst_return(uuid, date, date, text, text, text, date, jsonb) to authenticated;
