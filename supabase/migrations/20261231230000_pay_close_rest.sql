-- Payment sheet, after the first night on real mails: the rest of an invoice can be closed when no more money will come (TDS, bank or TReDS charges, rounding),
-- and the mails that were passed over are read again.
alter table public.pay_payments add column less boolean not null default false; -- true: not money, the part that was closed

create or replace view public.v_pay_done with (security_invoker = true) as
  with paid as (select p.side, p.due_key, sum(p.amount) paid, coalesce(sum(p.amount) filter (where p.less), 0) less, max(p.paid_on) last, (array_agg(s.full_name order by p.created_at desc))[1] by_name
                  from public.pay_payments p left join public.staff s on s.id = p.created_by group by p.side, p.due_key),
       settled as (
         select 'in' side, entity, kind, salesperson person, po_no, invoice_no, invoice_date, credit_days, due_date, party, amount, received, 0::numeric tds, null::text purchased_for, null::text broker, null::text category, null::text file_url, remark, last_paid, due_key, app_id, row_id
           from public.v_receivables where pending < 0.5
         union all
         select 'out', entity, null, buyer, null, invoice_no, invoice_date, credit_days, due_date, vendor, amount, paid, tds, purchased_for, broker, null, file_url, remark, last_paid, due_key, app_id, row_id from public.v_payables where pending < 0.5
         union all
         select 'exp', entity, null, null, null, invoice_no, invoice_date, null, null, vendor, amount, paid, tds, null, null, category, file_url, remark, last_paid, due_key, app_id, row_id from public.v_exp_due where pending < 0.5)
  select s.side, s.entity, s.kind, s.person, s.po_no, s.invoice_no, s.invoice_date, s.credit_days, s.due_date, s.party, s.amount, (s.received - coalesce(p.less, 0))::numeric received, s.tds, s.purchased_for, s.broker, s.category, s.file_url, s.remark,
         p.last done_on, case when p.due_key is null then 'sheet' else 'app' end how, p.by_name done_by, coalesce(p.less, 0)::numeric last_pending, s.due_key, null::uuid row_id
    from settled s left join paid p on p.side = s.side and p.due_key = s.due_key
  union all
  select r.side, r.entity, r.kind, r.person, r.po_no, r.invoice_no, r.invoice_date, r.credit_days, r.due_date, r.party, r.amount, (r.received + coalesce(p.paid, 0) - coalesce(p.less, 0))::numeric, r.tds, r.purchased_for, r.broker, r.category, r.file_url, r.remark,
         coalesce(p.last, (r.left_at at time zone 'Asia/Kolkata')::date), case when p.due_key is not null then 'app' when r.origin = 'form' then 'form' else 'sheet' end, coalesce(p.by_name, st.full_name),
         (greatest(0, r.pending - coalesce(p.paid, 0)) + coalesce(p.less, 0))::numeric, r.due_key, r.id
    from public.pay_rows r
    left join paid p on p.side = r.side and p.due_key = r.due_key
    left join public.staff st on st.id = r.done_by
   where r.kept_at is null and (select app.can('money'))
     and not exists (select 1 from app.v_receivables_store s where r.side = 'in' and s.entity = r.entity and app.key_part(s.invoice_no) = r.no_key and app.same_invoice('in', r.invoice_no, r.party, r.amount, s.party, s.amount))
     and not exists (select 1 from app.v_payables_store s where r.side = 'out' and s.entity = r.entity and app.key_part(s.invoice_no) = r.no_key and app.same_invoice('out', r.invoice_no, r.party, r.amount, s.vendor, s.amount))
     and not exists (select 1 from app.v_exp_due_store s where r.side = 'exp' and s.entity = r.entity and app.key_part(s.invoice_no) = r.no_key and app.same_invoice('exp', r.invoice_no, r.party, r.amount, s.vendor, s.amount))
     and not exists (select 1 from public.pay_entries e where e.kind = case r.side when 'in' then 'sales' when 'out' then 'purchase' else 'expense' end and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(r.entity, r.invoice_no, r.party))
     and not exists (select 1 from public.pay_hidden h where h.kind = case r.side when 'in' then 'receivable' when 'out' then 'payable' else 'expense' end and h.row_key = r.due_key);

-- money received or paid, and with p_close the rest closed in the same step. Gives the entries made, so the Undo can take back both.
create function public.add_pay_money(p_side text, p_due_key text, p_amount numeric, p_paid_on date, p_note text, p_close boolean) returns uuid[] language plpgsql security definer set search_path to 'public' as $$
declare v_ids uuid[]; v_rest numeric; v_id uuid;
begin
  v_ids := array[public.add_pay_payment(p_side, p_due_key, p_amount, p_paid_on, p_note)];
  if p_close then
    select case p_side when 'in' then (select pending from public.v_receivables where due_key = p_due_key limit 1) when 'out' then (select pending from public.v_payables where due_key = p_due_key limit 1)
                       else (select pending from public.v_exp_due where due_key = p_due_key limit 1) end into v_rest;
    if round(coalesce(v_rest, 0), 2) > 0 then
      v_id := public.add_pay_payment(p_side, p_due_key, round(v_rest, 2), p_paid_on, 'Closed without money: TDS, charges or rounding');
      update public.pay_payments set less = true where id = v_id;
      v_ids := v_ids || v_id;
    end if;
  end if;
  return v_ids;
end $$;
revoke all on function public.add_pay_money(text, text, numeric, date, text, boolean) from public, anon, authenticated;
grant execute on function public.add_pay_money(text, text, numeric, date, text, boolean) to authenticated;

create or replace function public.take_pay_mail(p_id uuid, p_lines jsonb) returns integer language plpgsql security definer set search_path to 'public' as $$
declare m public.pay_mails; l record; v_ids uuid[] := '{}'; v_sum numeric := 0; v_n integer := 0;
begin
  perform app.require_payer();
  select * into m from public.pay_mails where id = p_id for update;
  if not found or m.status <> 'new' then raise exception 'That payment has been dealt with already'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 60 then raise exception 'Choose the invoices it pays'; end if;
  for l in select * from jsonb_to_recordset(p_lines) as x(side text, key text, amount numeric, close boolean) loop
    if (m.side = 'in') <> (l.side = 'in') then raise exception 'Choose the invoices it pays'; end if;
    v_sum := v_sum + coalesce(l.amount, 0); v_n := v_n + 1;
    v_ids := v_ids || public.add_pay_money(l.side, l.key, l.amount, least(coalesce(m.paid_on, (m.received_at at time zone 'Asia/Kolkata')::date), app.today()), concat_ws(' ', 'From mail', case when m.reference is not null then 'UTR ' || m.reference end), coalesce(l.close, false));
  end loop;
  if v_sum > m.amount + 1 then raise exception 'The invoices add up to more than the payment'; end if;
  update public.pay_mails set status = 'added', payments = v_ids, decided_by = app.my_staff_id(), decided_at = now() where id = p_id;
  return v_n;
end $$;

-- mails in which nothing was found are looked at once more with the corrected reading
delete from public.pay_mails_read where result in ('nothing', 'failed');
