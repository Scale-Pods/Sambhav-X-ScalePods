-- Invoices and payments can be entered in the app (with the bill attached), money can be marked received or paid by hand, rows can be
-- removed, and every removal can be undone for a short while.
--
-- The Payment Better sheets are still copied in. So nothing entered here is written into the copied rows: entries, payments and removals
-- sit in their own tables and the list views put them together. A row removed here stays in the sheet and simply is not shown.

-- ---------------------------------------------------------------- what people enter
create table if not exists public.pay_entries (
  id            uuid primary key default gen_random_uuid(),
  seq           serial,
  kind          text not null check (kind in ('sales', 'purchase', 'expense', 'gpay', 'petty', 'brokerage')),
  entity        text check (entity in ('SPF', 'SAI')),
  doc_no        text,
  doc_date      date not null,
  party         text,            -- customer, supplier, paid to, for whom
  amount        numeric(16, 2) not null check (amount > 0),
  credit_days   integer,
  tds           numeric(14, 2),
  salesperson   text,
  po_no         text,
  broker        text,
  category      text,            -- expense type, what for, on what
  person        text,            -- bought by, paid by, spent by
  purchased_for text,
  transporter   text,
  weight        numeric(14, 3),
  rate          numeric(14, 2),
  unit          text,
  note          text,
  file_name     text,
  file_mime     text,
  file_bytes    bytea,
  created_by    uuid references public.staff (id),
  created_at    timestamptz not null default now()
);
create index if not exists pay_entries_kind on public.pay_entries (kind, doc_date);

-- money marked received (in), paid to a supplier (out) or an expense marked paid (exp)
create table if not exists public.pay_payments (
  id           uuid primary key default gen_random_uuid(),
  side         text not null check (side in ('in', 'out', 'exp')),
  due_key      text not null,
  invoice_no   text,
  party        text,
  entity       text,
  amount       numeric(16, 2) not null check (amount > 0),
  base_pending numeric(16, 2) not null,   -- what the sheet said was owed when the first payment was marked: so it is not counted twice later
  paid_on      date not null,
  note         text,
  created_by   uuid references public.staff (id),
  created_at   timestamptz not null default now()
);
create index if not exists pay_payments_due on public.pay_payments (side, due_key);

-- rows taken off the screens (they stay in the sheet)
create table if not exists public.pay_hidden (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('sales', 'purchase', 'expense', 'gpay', 'petty', 'brokerage', 'receivable', 'payable')),
  row_key    text not null,
  doc_key    text,
  label      text,
  created_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  unique (kind, row_key)
);

do $$
declare t text;
begin
  foreach t in array array['pay_entries', 'pay_payments', 'pay_hidden'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists internal_read on public.%I', t);
    execute format('create policy internal_read on public.%I for select to authenticated using ((select app.is_internal()))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- how a row is recognised again after the sheet is copied afresh
create or replace function app.key_part(p text) returns text language sql immutable as $$
  select upper(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g'))
$$;
create or replace function app.doc_key(p_entity text, p_no text, p_party text) returns text language sql immutable as $$
  select md5(concat_ws('|', coalesce(p_entity, ''), app.key_part(p_no), app.key_part(p_party)))
$$;
create or replace function app.due_key(p_entity text, p_no text, p_party text, p_amount numeric) returns text language sql immutable as $$
  select md5(concat_ws('|', coalesce(p_entity, ''), app.key_part(p_no), app.key_part(p_party), coalesce(round(p_amount, 2)::text, '')))
$$;
create or replace function app.row_key(p_entity text, p_no text, p_party text, p_amount numeric, p_date text) returns text language sql immutable as $$
  select md5(concat_ws('|', coalesce(p_entity, ''), app.key_part(p_no), app.key_part(p_party), coalesce(round(p_amount, 2)::text, ''), coalesce(p_date, '')))
$$;
grant execute on function app.key_part(text), app.doc_key(text, text, text), app.due_key(text, text, text, numeric), app.row_key(text, text, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------- the lists: the sheet's rows (less removed ones) and the app's own
-- New columns go at the end: app_id (set for a row entered here), ref (names the row for Remove), and doc_key.
create or replace view public.v_sales_invoices with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(s.entity, s.invoice_no, s.client, s.amount, s.invoice_date::text) as ref,
         app.doc_key(s.entity, s.invoice_no, s.client) as doc_key, null::text as file_url
    from app.v_sales_invoices_store s
   where (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind = 'sales' and h.row_key = app.row_key(s.entity, s.invoice_no, s.client, s.amount, s.invoice_date::text))
     and not exists (select 1 from public.pay_entries e where e.kind = 'sales' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.client))
  union all
  select e.entity, 1000000000 + e.seq, (e.created_at at time zone 'Asia/Kolkata'), e.doc_no, e.doc_date, e.party, e.salesperson, e.po_no, e.credit_days::numeric, e.amount,
         st.full_name, null::text, null::text, e.transporter, app.fy_label(e.doc_date), e.doc_date + coalesce(e.credit_days, 0), 1::bigint, 1::bigint, false,
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party), case when e.file_name is not null then '/api/payments/file/' || e.id end
    from public.pay_entries e left join public.staff st on st.id = e.created_by
   where e.kind = 'sales' and (select app.is_internal());

create or replace view public.v_purchase_invoices with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, s.invoice_date::text) as ref,
         app.doc_key(s.entity, s.invoice_no, s.vendor) as doc_key
    from app.v_purchase_invoices_store s
   where (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind = 'purchase' and h.row_key = app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, s.invoice_date::text))
     and not exists (select 1 from public.pay_entries e where e.kind = 'purchase' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.vendor))
  union all
  select e.entity, 1000000000 + e.seq, (e.created_at at time zone 'Asia/Kolkata'), e.doc_no, e.doc_date, e.party, e.credit_days::numeric, e.amount, null::text, e.broker,
         e.person, e.purchased_for, case when e.file_name is not null then '/api/payments/file/' || e.id end, e.weight, e.rate, e.unit, null::numeric, e.tds,
         app.fy_label(e.doc_date), e.doc_date + coalesce(e.credit_days, 0), 1::bigint, 1::bigint,
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party)
    from public.pay_entries e
   where e.kind = 'purchase' and (select app.is_internal());

create or replace view public.v_expenses with (security_invoker = true) as
  with paid as (select due_key, sum(amount) as paid from public.pay_payments where side = 'exp' group by due_key)
  select s.*, null::uuid as app_id, app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, coalesce(s.invoice_date::text, s.entered_at::text)) as ref,
         app.doc_key(s.entity, s.invoice_no, s.vendor) as doc_key,
         app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, coalesce(s.invoice_date::text, s.entered_at::text)) as due_key, p.paid
    from app.v_expenses_store s
    left join paid p on p.due_key = app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, coalesce(s.invoice_date::text, s.entered_at::text))
   where (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind = 'expense' and h.row_key = app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, coalesce(s.invoice_date::text, s.entered_at::text)))
     and not exists (select 1 from public.pay_entries e where e.kind = 'expense' and e.doc_no is not null and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.vendor))
  union all
  select e.entity, 1000000000 + e.seq, (e.created_at at time zone 'Asia/Kolkata'), e.category, e.doc_no, e.doc_date, e.party, e.amount, e.tds, null::text,
         case when e.file_name is not null then '/api/payments/file/' || e.id end, app.fy_label(e.doc_date),
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party), e.id::text, p.paid
    from public.pay_entries e left join paid p on p.due_key = e.id::text
   where e.kind = 'expense' and (select app.is_internal());

-- who owes us. A payment marked here comes off what the sheet says is owed; when the sheet later records the same money it is not taken off twice.
create or replace view public.v_receivables with (security_invoker = true) as
  with paid as (select due_key, sum(amount) as paid, max(base_pending) as base from public.pay_payments where side = 'in' group by due_key)
  select s.entity, s.row_no, s.kind, s.salesperson, s.po_no, s.invoice_no, s.invoice_date, s.credit_days, s.due_date, s.party, s.amount,
         (coalesce(s.received, 0) + coalesce(s.pending - n.pending, 0))::numeric as received, n.pending, s.overdue_days,
         null::uuid as app_id, app.due_key(s.entity, s.invoice_no, s.party, s.amount) as ref, app.doc_key(s.entity, s.invoice_no, s.party) as doc_key,
         app.due_key(s.entity, s.invoice_no, s.party, s.amount) as due_key
    from app.v_receivables_store s
    left join paid p on p.due_key = app.due_key(s.entity, s.invoice_no, s.party, s.amount)
    cross join lateral (select case when p.paid is null then s.pending else greatest(0, least(s.pending, p.base - p.paid)) end as pending) n
   where (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where (h.kind = 'receivable' and h.row_key = app.due_key(s.entity, s.invoice_no, s.party, s.amount))
                        or (h.kind = 'sales' and h.doc_key = app.doc_key(s.entity, s.invoice_no, s.party)))
     and not exists (select 1 from public.pay_entries e where e.kind = 'sales' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.party))
  union all
  select e.entity, 1000000000 + e.seq, null::text, e.salesperson, e.po_no, e.doc_no, e.doc_date, e.credit_days::numeric, e.doc_date + coalesce(e.credit_days, 0), e.party, e.amount,
         coalesce(p.paid, 0)::numeric, greatest(0, e.amount - coalesce(p.paid, 0))::numeric,
         greatest(0, current_date - (e.doc_date + coalesce(e.credit_days, 0))),
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party), e.id::text
    from public.pay_entries e left join paid p on p.due_key = e.id::text
   where e.kind = 'sales' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind = 'receivable' and h.row_key = e.id::text);

create or replace view public.v_payables with (security_invoker = true) as
  with paid as (select due_key, sum(amount) as paid, max(base_pending) as base from public.pay_payments where side = 'out' group by due_key)
  select s.entity, s.row_no, s.checked, s.invoice_no, s.invoice_date, s.file_url, s.buyer, s.purchased_for, s.credit_days, s.due_date, s.broker, s.vendor, s.amount, s.advance, s.tds,
         n.pending, s.remark, s.overdue_days,
         null::uuid as app_id, app.due_key(s.entity, s.invoice_no, s.vendor, s.amount) as ref, app.doc_key(s.entity, s.invoice_no, s.vendor) as doc_key,
         app.due_key(s.entity, s.invoice_no, s.vendor, s.amount) as due_key
    from app.v_payables_store s
    left join paid p on p.due_key = app.due_key(s.entity, s.invoice_no, s.vendor, s.amount)
    cross join lateral (select case when p.paid is null then s.pending else greatest(0, least(s.pending, p.base - p.paid)) end as pending) n
   where (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where (h.kind = 'payable' and h.row_key = app.due_key(s.entity, s.invoice_no, s.vendor, s.amount))
                        or (h.kind = 'purchase' and h.doc_key = app.doc_key(s.entity, s.invoice_no, s.vendor)))
     and not exists (select 1 from public.pay_entries e where e.kind = 'purchase' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.vendor))
  union all
  select e.entity, 1000000000 + e.seq, true, e.doc_no, e.doc_date, case when e.file_name is not null then '/api/payments/file/' || e.id end, null::text, e.purchased_for,
         e.credit_days::numeric, e.doc_date + coalesce(e.credit_days, 0), e.broker, e.party, e.amount, 0::numeric, coalesce(e.tds, 0),
         greatest(0, e.amount - coalesce(e.tds, 0) - coalesce(p.paid, 0))::numeric, e.note,
         greatest(0, current_date - (e.doc_date + coalesce(e.credit_days, 0))),
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party), e.id::text
    from public.pay_entries e left join paid p on p.due_key = e.id::text
   where e.kind = 'purchase' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind = 'payable' and h.row_key = e.id::text);

create or replace view public.v_gpay_payments with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(null, s.description, s.for_whom, s.amount, s.entered_at::text) as ref
    from app.v_gpay_payments_store s
   where (select app.is_internal()) and not exists (select 1 from public.pay_hidden h where h.kind = 'gpay' and h.row_key = app.row_key(null, s.description, s.for_whom, s.amount, s.entered_at::text))
  union all
  select 1000000000 + e.seq, e.doc_date::timestamp, e.category, e.party, e.amount, e.person, case when e.file_name is not null then '/api/payments/file/' || e.id end,
         app.fy_label(e.doc_date), e.id, e.id::text
    from public.pay_entries e where e.kind = 'gpay' and (select app.is_internal());

create or replace view public.v_petty_expenses with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(null, s.what, s.who, s.amount, s.entered_at::text) as ref
    from app.v_petty_expenses_store s
   where (select app.is_internal()) and not exists (select 1 from public.pay_hidden h where h.kind = 'petty' and h.row_key = app.row_key(null, s.what, s.who, s.amount, s.entered_at::text))
  union all
  select 1000000000 + e.seq, e.doc_date::timestamp, e.person, e.category, e.amount, case when e.file_name is not null then '/api/payments/file/' || e.id end,
         app.fy_label(e.doc_date), e.id, e.id::text
    from public.pay_entries e where e.kind = 'petty' and (select app.is_internal());

create or replace view public.v_brokerage with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(s.entity, s.broker, s.party, s.basic_amount, s.entry_date::text) as ref, null::text as file_url
    from app.v_brokerage_store s
   where (select app.is_internal()) and not exists (select 1 from public.pay_hidden h where h.kind = 'brokerage' and h.row_key = app.row_key(s.entity, s.broker, s.party, s.basic_amount, s.entry_date::text))
  union all
  select e.entity, 1000000000 + e.seq, e.doc_date, e.party, e.broker, e.weight, e.rate, e.unit, e.amount, e.id, e.id::text,
         case when e.file_name is not null then '/api/payments/file/' || e.id end
    from public.pay_entries e where e.kind = 'brokerage' and (select app.is_internal());

-- ---------------------------------------------------------------- enter, mark, remove
create or replace function public.add_pay_entry(p jsonb, p_file_name text, p_file_mime text, p_file_base64 text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_kind text := p ->> 'kind';
  v_entity text := nullif(p ->> 'entity', '');
  v_no text := nullif(left(btrim(coalesce(p ->> 'doc_no', '')), 80), '');
  v_party text := nullif(left(btrim(coalesce(p ->> 'party', '')), 160), '');
  v_category text := nullif(left(btrim(coalesce(p ->> 'category', '')), 200), '');
  v_person text := nullif(left(btrim(coalesce(p ->> 'person', '')), 80), '');
  v_date date := nullif(p ->> 'doc_date', '')::date;
  v_amount numeric := nullif(p ->> 'amount', '')::numeric;
  v_file boolean := coalesce(p_file_base64, '') <> '';
  v_id uuid;
begin
  perform app.require_adder();
  if v_kind is null or v_kind not in ('sales', 'purchase', 'expense', 'gpay', 'petty', 'brokerage') then raise exception 'Choose what is being entered'; end if;
  if v_kind in ('sales', 'purchase', 'expense', 'brokerage') and coalesce(v_entity, '') not in ('SPF', 'SAI') then raise exception 'Choose the company'; end if;
  if v_date is null or v_date < date '2012-01-01' or v_date > current_date + 366 then raise exception 'Check the date'; end if;
  if v_amount is null or v_amount <= 0 or v_amount > 10000000000 then raise exception 'Type the amount'; end if;
  if v_kind in ('sales', 'purchase') and (v_no is null or v_party is null) then raise exception 'Type the invoice number and the name'; end if;
  if v_kind = 'expense' and (v_party is null or v_category is null) then raise exception 'Type what the expense is and who was paid'; end if;
  if v_kind = 'gpay' and v_category is null then raise exception 'Type what it was for'; end if;
  if v_kind = 'petty' and (v_category is null or v_person is null) then raise exception 'Type who spent it and on what'; end if;
  if v_kind = 'brokerage' and v_party is null then raise exception 'Type the party'; end if;
  if length(p_file_base64) > 8000000 then raise exception 'The file is too large'; end if;
  if (v_kind = 'sales' and exists (select 1 from public.v_sales_invoices where doc_key = app.doc_key(v_entity, v_no, v_party)))
     or (v_kind = 'purchase' and exists (select 1 from public.v_purchase_invoices where doc_key = app.doc_key(v_entity, v_no, v_party)))
     or (v_kind = 'expense' and v_no is not null and exists (select 1 from public.v_expenses where doc_key = app.doc_key(v_entity, v_no, v_party))) then
    raise exception 'Invoice % of % is already in the list', v_no, v_party;
  end if;
  insert into public.pay_entries (kind, entity, doc_no, doc_date, party, amount, credit_days, tds, salesperson, po_no, broker, category, person, purchased_for, transporter,
                                  weight, rate, unit, note, file_name, file_mime, file_bytes, created_by)
  values (v_kind, v_entity, v_no, v_date, v_party, v_amount, least(greatest(nullif(p ->> 'credit_days', '')::int, 0), 3650), nullif(p ->> 'tds', '')::numeric,
          nullif(left(btrim(coalesce(p ->> 'salesperson', '')), 80), ''), nullif(left(btrim(coalesce(p ->> 'po_no', '')), 80), ''),
          nullif(left(btrim(coalesce(p ->> 'broker', '')), 80), ''), v_category, v_person,
          nullif(left(btrim(coalesce(p ->> 'purchased_for', '')), 160), ''), nullif(left(btrim(coalesce(p ->> 'transporter', '')), 120), ''),
          nullif(p ->> 'weight', '')::numeric, nullif(p ->> 'rate', '')::numeric, nullif(left(btrim(coalesce(p ->> 'unit', '')), 20), ''),
          nullif(left(btrim(coalesce(p ->> 'note', '')), 500), ''),
          case when v_file then left(p_file_name, 200) end, case when v_file then left(p_file_mime, 120) end, case when v_file then decode(p_file_base64, 'base64') end, app.my_staff_id())
  returning id into v_id;
  perform app.log_change('pay_entry_added', 'pay_entries', v_id, null, p);
  return v_id;
end $$;

-- money received from a customer, paid to a supplier, or an expense paid
create or replace function public.add_pay_payment(p_side text, p_due_key text, p_amount numeric, p_paid_on date, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v record;
  v_base numeric;
  v_id uuid;
begin
  perform app.require_adder();
  if p_side = 'in' then
    select invoice_no, party, entity, pending, app_id, amount into v from public.v_receivables where due_key = p_due_key limit 1;
  elsif p_side = 'out' then
    select invoice_no, vendor as party, entity, pending, app_id, amount - coalesce(tds, 0) as amount into v from public.v_payables where due_key = p_due_key limit 1;
  elsif p_side = 'exp' then
    select invoice_no, vendor as party, entity, amount - coalesce(paid, 0) as pending, app_id, amount into v from public.v_expenses where due_key = p_due_key limit 1;
  else
    raise exception 'Choose what was paid';
  end if;
  if not found then raise exception 'That entry is no longer in the list'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Type the amount'; end if;
  if p_amount > v.pending + 0.5 then raise exception 'That is more than is still owed'; end if;
  if p_paid_on is null or p_paid_on > current_date + 1 then raise exception 'Check the date'; end if;
  perform pg_advisory_xact_lock(hashtext(p_side || p_due_key));
  select max(base_pending) into v_base from public.pay_payments where side = p_side and due_key = p_due_key;
  if v_base is null then
    v_base := case when v.app_id is not null then v.amount else v.pending end;
  end if;
  insert into public.pay_payments (side, due_key, invoice_no, party, entity, amount, base_pending, paid_on, note, created_by)
  values (p_side, p_due_key, v.invoice_no, v.party, v.entity, p_amount, v_base, p_paid_on, nullif(left(btrim(coalesce(p_note, '')), 300), ''), app.my_staff_id())
  returning id into v_id;
  perform app.log_change('payment_marked', 'pay_payments', v_id, null, jsonb_build_object('side', p_side, 'invoice_no', v.invoice_no, 'party', v.party, 'amount', p_amount));
  return v_id;
end $$;

create or replace function public.remove_pay_payment(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform app.require_adder();
  -- whoever marked it may take it straight back (the Undo button); after that it is a removal like any other
  if not exists (select 1 from public.pay_payments p where p.id = p_id and p.created_by = app.my_staff_id() and p.created_at > now() - interval '2 minutes') then
    perform app.require_remover();
  end if;
  select to_jsonb(p) into v_before from public.pay_payments p where p.id = p_id;
  if v_before is null then raise exception 'No such payment'; end if;
  perform app.log_change('payment_removed', 'pay_payments', p_id, v_before);
  delete from public.pay_payments where id = p_id;
end $$;

create or replace function public.remove_pay_entry(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform app.require_remover();
  select to_jsonb(e) - 'file_bytes' into v_before from public.pay_entries e where e.id = p_id;
  if v_before is null then raise exception 'No such entry'; end if;
  perform app.log_change('pay_entry_removed', 'pay_entries', p_id, v_before);
  delete from public.pay_payments where due_key = p_id::text;
  delete from public.pay_hidden where row_key = p_id::text;
  delete from public.pay_entries where id = p_id;
end $$;

create or replace function public.hide_pay_row(p_kind text, p_ref text, p_doc_key text, p_label text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform app.require_remover();
  if p_ref !~ '^([0-9a-f]{32}|[0-9a-f-]{36})$' then raise exception 'No such row'; end if;
  insert into public.pay_hidden (kind, row_key, doc_key, label, created_by)
  values (p_kind, p_ref, nullif(p_doc_key, ''), left(p_label, 200), app.my_staff_id())
  on conflict (kind, row_key) do nothing
  returning id into v_id;
  if v_id is not null then
    perform app.log_change('pay_row_removed', 'pay_hidden', v_id, jsonb_build_object('kind', p_kind, 'row', left(p_label, 200)));
  end if;
end $$;

-- ---------------------------------------------------------------- undo
-- While remove_with_undo runs, every row it changes is copied aside; undo_remove puts them back. Kept an hour at the most.
create table if not exists app.undo_log (
  seq      bigserial primary key,
  batch    uuid not null,
  staff_id uuid,
  at       timestamptz not null default now(),
  tbl      text not null,
  op       text not null,
  data     jsonb not null
);
create index if not exists undo_log_batch on app.undo_log (batch);
revoke all on app.undo_log from public, anon, authenticated;

create or replace function app.capture_undo() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into app.undo_log (batch, staff_id, tbl, op, data)
  values (current_setting('app.undo_batch')::uuid, app.my_staff_id(), format('%I.%I', tg_table_schema, tg_table_name), lower(tg_op),
          to_jsonb(case when tg_op = 'INSERT' then new else old end));
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['mill_po_uploads', 'mill_po_lines', 'mill_invoices', 'vehicle_weight_log', 'gst_return_files', 'gst_return_lines',
                           'market_notes', 'market_companies', 'documents', 'drafts', 'pay_entries', 'pay_payments', 'pay_hidden'] loop
    execute format('drop trigger if exists undo_capture on public.%I', t);
    execute format('create trigger undo_capture after insert or update or delete on public.%I for each row when (current_setting(''app.undo_batch'', true) is not null and current_setting(''app.undo_batch'', true) <> '''') execute function app.capture_undo()', t);
  end loop;
end $$;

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
             case when op = 'delete' and tbl in ('public.mill_po_uploads', 'public.gst_return_files', 'public.pay_entries') then 0 else 1 end,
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
  foreach f in array array['add_pay_entry(jsonb, text, text, text)', 'add_pay_payment(text, text, numeric, date, text)', 'remove_pay_payment(uuid)', 'remove_pay_entry(uuid)',
                           'hide_pay_row(text, text, text, text)', 'remove_with_undo(text, text)', 'undo_remove(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
