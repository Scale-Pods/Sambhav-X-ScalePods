-- The payment sheets in the app: cells that can be changed by hand, Pending and Done, invoices the form has and the pending list has not, and payments found in the mail.
-- Nothing here is written to the Google Sheets. The sheet's rows stay as copied; what people change in the app sits beside them and the views put both together.

-- ---------------------------------------------------------------- 1. the pending expenses (tab Exp of the Payment Better sheets), stored like the other sheet lists
create materialized view app.v_exp_due_store as
select case r.source_key when 'spf_payment_better' then 'SPF' else 'SAI' end entity, r.row_no,
       nullif(btrim(r.cells ->> 1), '') category, nullif(btrim(r.cells ->> 2), '') invoice_no, app.sheet_date(r.cells ->> 3) invoice_date,
       coalesce(r.links ->> '4', nullif(btrim(r.cells ->> 4), '')) file_url, nullif(btrim(r.cells ->> 5), '') vendor, app.sheet_num(r.cells ->> 6) amount,
       coalesce(app.sheet_num(r.cells ->> 7), 0) advance, coalesce(app.sheet_num(r.cells ->> 8), 0) tds,
       coalesce(app.sheet_num(r.cells ->> 9), app.sheet_num(r.cells ->> 6) - coalesce(app.sheet_num(r.cells ->> 7), 0) - coalesce(app.sheet_num(r.cells ->> 8), 0)) pending,
       nullif(btrim(r.cells ->> 10), '') remark
  from public.sheet_rows r
 where r.source_key in ('spf_payment_better', 'sai_payment_better') and r.tab = 'Exp' and r.deleted_at is null and r.row_no > 1
   and nullif(btrim(r.cells ->> 5), '') is not null and app.sheet_num(r.cells ->> 6) is not null;
revoke all on app.v_exp_due_store from public, anon;
grant select on app.v_exp_due_store to authenticated;

-- ---------------------------------------------------------------- 2. rows of a pending list that are not in the sheet (any more)
-- origin 'sheet': the team deleted the row, which is how they mark an invoice as paid. origin 'form': entered on the Google form, never put on the pending list.
-- kept_at set: a person put it (back) on Pending. Otherwise it stands under Done.
create table public.pay_rows (
  id uuid primary key default gen_random_uuid(), seq serial,
  side text not null check (side in ('in', 'out', 'exp')), entity text not null check (entity in ('SPF', 'SAI')),
  kind text, person text, po_no text, invoice_no text, invoice_date date, credit_days numeric, due_date date, party text, amount numeric not null, received numeric not null default 0, tds numeric not null default 0,
  pending numeric not null default 0, purchased_for text, broker text, category text, file_url text, remark text,
  due_key text not null, no_key text generated always as (upper(regexp_replace(btrim(coalesce(invoice_no, '')), '\s+', ' ', 'g'))) stored,
  origin text not null default 'sheet' check (origin in ('sheet', 'form')), left_at timestamptz not null default now(),
  kept_at timestamptz, kept_by uuid references public.staff (id), done_by uuid references public.staff (id), created_at timestamptz not null default now(),
  unique (side, due_key));
create index pay_rows_no on public.pay_rows (side, entity, no_key);

-- one changed cell. base is what the sheet said then: when the sheet's own cell changes afterwards, the sheet's newer value counts again.
create table public.pay_edits (
  id uuid primary key default gen_random_uuid(), side text not null check (side in ('in', 'out', 'exp')), due_key text not null,
  field text not null check (field in ('kind', 'person', 'po_no', 'credit_days', 'remark', 'colour', 'checked', 'purchased_for', 'broker', 'tds', 'category')),
  value text, base text, invoice_no text, party text, changed_by uuid references public.staff (id) default app.my_staff_id(), changed_at timestamptz not null default now(),
  unique (side, due_key, field));

-- a payment announced in a mail (a customer's payment advice, the bank's transfer mail). Offered to a person, never booked by itself.
create table public.pay_mails (
  id uuid primary key default gen_random_uuid(), side text not null check (side in ('in', 'out')), entity text check (entity in ('SPF', 'SAI')),
  mailbox_id uuid references public.mailboxes (id) on delete set null, gmail_thread_id text, message_id uuid unique, from_addr text, subject text, received_at timestamptz,
  party text, amount numeric not null check (amount > 0), paid_on date, reference text, lines jsonb not null default '[]',
  status text not null default 'new' check (status in ('new', 'added', 'aside')), payments uuid[], decided_by uuid references public.staff (id), decided_at timestamptz, created_at timestamptz not null default now());
create index pay_mails_new on public.pay_mails (status, received_at desc);
-- the mails already looked at, so none is read twice
create table public.pay_mails_read (message_id uuid primary key, result text not null, tries integer not null default 1, read_at timestamptz not null default now());

do $$
declare t text;
begin
  foreach t in array array['pay_rows', 'pay_edits', 'pay_mails', 'pay_mails_read'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['pay_rows', 'pay_edits', 'pay_mails'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy internal_read on public.%I for select to authenticated using ((select app.can(''money'')))', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_person()', t || '_person', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- 3. small helpers
create function app.cell(p_edits jsonb, p_field text, p_sheet text) returns text language sql immutable as $$
  select case when p_edits ? p_field and (p_edits -> p_field ->> 'b') is not distinct from p_sheet then p_edits -> p_field ->> 'v' else p_sheet end
$$;
-- our own numbers ("1023/26-27") are unique; any other number belongs to one party (or, after a corrected name, to the same amount)
create function app.same_invoice(p_side text, p_no text, p_party text, p_amount numeric, q_party text, q_amount numeric) returns boolean language sql immutable as $$
  select (p_side = 'in' and coalesce(p_no, '') ~ '/\d\d-\d\d\s*$') or app.key_part(p_party) = app.key_part(q_party) or round(p_amount) = round(q_amount)
$$;
grant execute on function app.cell(jsonb, text, text), app.same_invoice(text, text, text, numeric, text, numeric) to authenticated;
create function app.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
grant execute on function app.today() to authenticated;

-- ---------------------------------------------------------------- 4. the pending lists, with the changed cells and the rows kept by hand
create or replace view public.v_receivables with (security_invoker = true) as
  with paid as (select due_key, sum(amount) paid, max(base_pending) base, max(paid_on) last from public.pay_payments where side = 'in' group by due_key),
       ed as (select due_key, jsonb_object_agg(field, jsonb_build_object('v', value, 'b', base)) e from public.pay_edits where side = 'in' group by due_key),
       src as (
         select s.entity, s.row_no, s.kind, s.salesperson, s.po_no, s.invoice_no, s.invoice_date, s.credit_days, s.due_date, s.party, s.amount, coalesce(s.received, 0) received, s.pending,
                null::text remark, null::uuid app_id, null::uuid row_id, null::uuid by_id, app.due_key(s.entity, s.invoice_no, s.party, s.amount) k
           from app.v_receivables_store s
         union all
         select r.entity, 900000000 + r.seq, r.kind, r.person, r.po_no, r.invoice_no, r.invoice_date, r.credit_days, r.due_date, r.party, r.amount, r.received, r.pending, r.remark, null, r.id, r.kept_by, r.due_key
           from public.pay_rows r
          where r.side = 'in' and r.kept_at is not null
            and not exists (select 1 from app.v_receivables_store s where s.entity = r.entity and app.key_part(s.invoice_no) = r.no_key and app.same_invoice('in', r.invoice_no, r.party, r.amount, s.party, s.amount))),
       lst as (
         select x.*, app.doc_key(x.entity, x.invoice_no, x.party) dk from src x
          where not exists (select 1 from public.pay_hidden h where (h.kind = 'receivable' and h.row_key = x.k) or (h.kind = 'sales' and h.doc_key = app.doc_key(x.entity, x.invoice_no, x.party)))
            and not exists (select 1 from public.pay_entries e where e.kind = 'sales' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(x.entity, x.invoice_no, x.party)
                               and not exists (select 1 from public.pay_hidden h where h.kind = 'sales' and h.row_key = e.id::text))
         union all
         select e.entity, 1000000000 + e.seq, null, e.salesperson, e.po_no, e.doc_no, e.doc_date, e.credit_days::numeric, e.doc_date + coalesce(e.credit_days, 0), e.party, e.amount, 0, e.amount, e.note, e.id, null, e.created_by, e.id::text,
                app.doc_key(e.entity, e.doc_no, e.party)
           from public.pay_entries e
          where e.kind = 'sales' and not exists (select 1 from public.pay_hidden h where h.kind in ('receivable', 'sales') and h.row_key = e.id::text))
  select l.entity, l.row_no, app.cell(ed.e, 'kind', l.kind) kind, app.cell(ed.e, 'person', l.salesperson) salesperson, app.cell(ed.e, 'po_no', l.po_no) po_no, l.invoice_no, l.invoice_date, c.days credit_days, c.due due_date, l.party, l.amount,
         (l.received + coalesce(l.pending - n.pending, 0))::numeric received, n.pending, greatest(0, app.today() - c.due) overdue_days,
         l.app_id, l.k ref, l.dk doc_key, l.k due_key,
         app.cell(ed.e, 'remark', l.remark) remark, app.cell(ed.e, 'colour', null) colour, p.last last_paid, l.row_id, l.by_id added_by
    from lst l
    left join paid p on p.due_key = l.k
    left join ed on ed.due_key = l.k
    cross join lateral (select app.cell(ed.e, 'credit_days', l.credit_days::text)::numeric days) d
    cross join lateral (select d.days, case when d.days is distinct from l.credit_days then l.invoice_date + coalesce(d.days, 0)::int else l.due_date end due) c
    cross join lateral (select case when p.paid is null then l.pending else greatest(0, least(l.pending, p.base - p.paid)) end pending) n
   where (select app.can('money'));

create or replace view public.v_payables with (security_invoker = true) as
  with paid as (select due_key, sum(amount) paid, max(base_pending) base, max(paid_on) last from public.pay_payments where side = 'out' group by due_key),
       ed as (select due_key, jsonb_object_agg(field, jsonb_build_object('v', value, 'b', base)) e, max(changed_at) filter (where field = 'checked' and value = 'true') checked_at from public.pay_edits where side = 'out' group by due_key),
       src as (
         select s.entity, s.row_no, s.checked, s.invoice_no, s.invoice_date, s.file_url, s.buyer, s.purchased_for, s.credit_days, s.due_date, s.broker, s.vendor, s.amount, coalesce(s.advance, 0) advance, coalesce(s.tds, 0) tds, s.pending, s.remark,
                null::uuid app_id, null::uuid row_id, null::uuid by_id, app.due_key(s.entity, s.invoice_no, s.vendor, s.amount) k
           from app.v_payables_store s
         union all
         select r.entity, 900000000 + r.seq, false, r.invoice_no, r.invoice_date, r.file_url, r.person, r.purchased_for, r.credit_days, r.due_date, r.broker, r.party, r.amount, r.received, r.tds, r.pending, r.remark, null, r.id, r.kept_by, r.due_key
           from public.pay_rows r
          where r.side = 'out' and r.kept_at is not null
            and not exists (select 1 from app.v_payables_store s where s.entity = r.entity and app.key_part(s.invoice_no) = r.no_key and app.same_invoice('out', r.invoice_no, r.party, r.amount, s.vendor, s.amount))),
       lst as (
         select x.*, app.doc_key(x.entity, x.invoice_no, x.vendor) dk from src x
          where not exists (select 1 from public.pay_hidden h where (h.kind = 'payable' and h.row_key = x.k) or (h.kind = 'purchase' and h.doc_key = app.doc_key(x.entity, x.invoice_no, x.vendor)))
            and not exists (select 1 from public.pay_entries e where e.kind = 'purchase' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(x.entity, x.invoice_no, x.vendor)
                               and not exists (select 1 from public.pay_hidden h where h.kind = 'purchase' and h.row_key = e.id::text))
         union all
         select e.entity, 1000000000 + e.seq, true, e.doc_no, e.doc_date, case when e.file_name is not null then '/api/payments/file/' || e.id end, e.person, e.purchased_for, e.credit_days::numeric, e.doc_date + coalesce(e.credit_days, 0),
                e.broker, e.party, e.amount, 0, coalesce(e.tds, 0), e.amount - coalesce(e.tds, 0), e.note, e.id, null, e.created_by, e.id::text, app.doc_key(e.entity, e.doc_no, e.party)
           from public.pay_entries e
          where e.kind = 'purchase' and not exists (select 1 from public.pay_hidden h where h.kind in ('payable', 'purchase') and h.row_key = e.id::text))
  select l.entity, l.row_no, app.cell(ed.e, 'checked', l.checked::text)::boolean checked, l.invoice_no, l.invoice_date, l.file_url, app.cell(ed.e, 'person', l.buyer) buyer, app.cell(ed.e, 'purchased_for', l.purchased_for) purchased_for,
         c.days credit_days, c.due due_date, app.cell(ed.e, 'broker', l.broker) broker, l.vendor, l.amount, l.advance, t.tds, n.pending, app.cell(ed.e, 'remark', l.remark) remark, greatest(0, app.today() - c.due) overdue_days,
         l.app_id, l.k ref, l.dk doc_key, l.k due_key,
         app.cell(ed.e, 'colour', null) colour, p.last last_paid, l.row_id, l.by_id added_by, (l.advance + coalesce(n0.pending - n.pending, 0))::numeric paid, case when app.cell(ed.e, 'checked', l.checked::text) = 'true' then ed.checked_at end checked_at
    from lst l
    left join paid p on p.due_key = l.k
    left join ed on ed.due_key = l.k
    cross join lateral (select app.cell(ed.e, 'credit_days', l.credit_days::text)::numeric days) d
    cross join lateral (select d.days, case when d.days is distinct from l.credit_days then l.invoice_date + coalesce(d.days, 0)::int else l.due_date end due) c
    cross join lateral (select coalesce(app.cell(ed.e, 'tds', l.tds::text)::numeric, 0) tds) t
    cross join lateral (select greatest(0, l.pending + l.tds - t.tds) pending) n0
    cross join lateral (select case when p.paid is null then n0.pending else greatest(0, least(n0.pending, p.base - p.paid)) end pending) n
   where (select app.can('money'));

-- expenses still to be paid. The key is the one of the expense log (v_expenses), so a payment marked on either list counts on both.
create view public.v_exp_due with (security_invoker = true) as
  with paid as (select due_key, sum(amount) paid, max(base_pending) base, max(paid_on) last from public.pay_payments where side = 'exp' group by due_key),
       ed as (select due_key, jsonb_object_agg(field, jsonb_build_object('v', value, 'b', base)) e from public.pay_edits where side = 'exp' group by due_key),
       lst as (
         select s.entity, s.row_no, s.category, s.invoice_no, s.invoice_date, s.file_url, s.vendor, s.amount, s.advance, s.tds, s.pending, s.remark, null::uuid app_id, null::uuid row_id, null::uuid by_id,
                app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, s.invoice_date::text) k
           from app.v_exp_due_store s
         union all
         select r.entity, 900000000 + r.seq, r.category, r.invoice_no, r.invoice_date, r.file_url, r.party, r.amount, r.received, r.tds, r.pending, r.remark, null, r.id, r.kept_by, r.due_key
           from public.pay_rows r
          where r.side = 'exp' and r.kept_at is not null
            and not exists (select 1 from app.v_exp_due_store s where s.entity = r.entity and app.key_part(s.invoice_no) = r.no_key and app.same_invoice('exp', r.invoice_no, r.party, r.amount, s.vendor, s.amount))
         union all
         select e.entity, 1000000000 + e.seq, e.category, e.doc_no, e.doc_date, case when e.file_name is not null then '/api/payments/file/' || e.id end, e.party, e.amount, 0, coalesce(e.tds, 0), e.amount - coalesce(e.tds, 0), e.note, e.id, null, e.created_by, e.id::text
           from public.pay_entries e where e.kind = 'expense')
  select l.entity, l.row_no, app.cell(ed.e, 'category', l.category) category, l.invoice_no, l.invoice_date, l.file_url, l.vendor, l.amount, (l.advance + coalesce(n0.pending - n.pending, 0))::numeric paid, t.tds, n.pending,
         app.cell(ed.e, 'remark', l.remark) remark, app.cell(ed.e, 'colour', null) colour, l.app_id, l.row_id, l.by_id added_by, p.last last_paid, l.k due_key
    from lst l
    left join paid p on p.due_key = l.k
    left join ed on ed.due_key = l.k
    cross join lateral (select coalesce(app.cell(ed.e, 'tds', l.tds::text)::numeric, 0) tds) t
    cross join lateral (select greatest(0, l.pending + l.tds - t.tds) pending) n0
    cross join lateral (select case when p.paid is null then n0.pending else greatest(0, least(n0.pending, p.base - p.paid)) end pending) n
   where (select app.can('money')) and not exists (select 1 from public.pay_hidden h where h.kind = 'expense' and h.row_key = l.k);

-- ---------------------------------------------------------------- 5. Done
create view public.v_pay_done with (security_invoker = true) as
  with paid as (select p.side, p.due_key, sum(p.amount) paid, max(p.paid_on) last, (array_agg(s.full_name order by p.created_at desc))[1] by_name
                  from public.pay_payments p left join public.staff s on s.id = p.created_by group by p.side, p.due_key),
       settled as (
         select 'in' side, entity, kind, salesperson person, po_no, invoice_no, invoice_date, credit_days, due_date, party, amount, received, 0::numeric tds, null::text purchased_for, null::text broker, null::text category, null::text file_url, remark, last_paid, due_key, app_id, row_id
           from public.v_receivables where pending < 0.5
         union all
         select 'out', entity, null, buyer, null, invoice_no, invoice_date, credit_days, due_date, vendor, amount, paid, tds, purchased_for, broker, null, file_url, remark, last_paid, due_key, app_id, row_id from public.v_payables where pending < 0.5
         union all
         select 'exp', entity, null, null, null, invoice_no, invoice_date, null, null, vendor, amount, paid, tds, null, null, category, file_url, remark, last_paid, due_key, app_id, row_id from public.v_exp_due where pending < 0.5)
  select s.side, s.entity, s.kind, s.person, s.po_no, s.invoice_no, s.invoice_date, s.credit_days, s.due_date, s.party, s.amount, s.received, s.tds, s.purchased_for, s.broker, s.category, s.file_url, s.remark,
         p.last done_on, case when p.due_key is null then 'sheet' else 'app' end how, p.by_name done_by, 0::numeric last_pending, s.due_key, null::uuid row_id
    from settled s left join paid p on p.side = s.side and p.due_key = s.due_key
  union all
  select r.side, r.entity, r.kind, r.person, r.po_no, r.invoice_no, r.invoice_date, r.credit_days, r.due_date, r.party, r.amount, (r.received + coalesce(p.paid, 0))::numeric, r.tds, r.purchased_for, r.broker, r.category, r.file_url, r.remark,
         coalesce(p.last, (r.left_at at time zone 'Asia/Kolkata')::date), case when p.due_key is not null then 'app' when r.origin = 'form' then 'form' else 'sheet' end, coalesce(p.by_name, st.full_name),
         greatest(0, r.pending - coalesce(p.paid, 0))::numeric, r.due_key, r.id
    from public.pay_rows r
    left join paid p on p.side = r.side and p.due_key = r.due_key
    left join public.staff st on st.id = r.done_by
   where r.kept_at is null and (select app.can('money'))
     and not exists (select 1 from app.v_receivables_store s where r.side = 'in' and s.entity = r.entity and app.key_part(s.invoice_no) = r.no_key and app.same_invoice('in', r.invoice_no, r.party, r.amount, s.party, s.amount))
     and not exists (select 1 from app.v_payables_store s where r.side = 'out' and s.entity = r.entity and app.key_part(s.invoice_no) = r.no_key and app.same_invoice('out', r.invoice_no, r.party, r.amount, s.vendor, s.amount))
     and not exists (select 1 from app.v_exp_due_store s where r.side = 'exp' and s.entity = r.entity and app.key_part(s.invoice_no) = r.no_key and app.same_invoice('exp', r.invoice_no, r.party, r.amount, s.vendor, s.amount))
     and not exists (select 1 from public.pay_entries e where e.kind = case r.side when 'in' then 'sales' when 'out' then 'purchase' else 'expense' end and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(r.entity, r.invoice_no, r.party))
     and not exists (select 1 from public.pay_hidden h where h.kind = case r.side when 'in' then 'receivable' when 'out' then 'payable' else 'expense' end and h.row_key = r.due_key);

-- ---------------------------------------------------------------- 6. on the form's log for the last 45 days, but never on a pending list
create view public.v_pay_missing with (security_invoker = true) as
  select 'in' side, s.entity, s.invoice_no, s.invoice_date, s.client party, s.amount, s.credit_days, s.salesperson person, s.po_no, null::text file_url, s.doc_key
    from public.v_sales_invoices s
   where s.app_id is null and s.entry_no = 1 and s.invoice_no is not null and s.amount > 0 and s.invoice_date between app.today() - 45 and app.today() + 3
     and not exists (select 1 from app.v_receivables_store x where x.entity = s.entity and app.key_part(x.invoice_no) = app.key_part(s.invoice_no) and app.same_invoice('in', s.invoice_no, s.client, s.amount, x.party, x.amount))
     and not exists (select 1 from public.pay_rows r where r.side = 'in' and r.entity = s.entity and r.no_key = app.key_part(s.invoice_no) and app.same_invoice('in', s.invoice_no, s.client, s.amount, r.party, r.amount))
  union all
  select 'out', s.entity, s.invoice_no, s.invoice_date, s.vendor, s.amount, s.credit_days, s.purchased_by, null, s.file_url, s.doc_key
    from public.v_purchase_invoices s
   where s.app_id is null and s.entry_no = 1 and s.invoice_no is not null and s.amount > 0 and s.invoice_date between app.today() - 45 and app.today() + 3
     and not exists (select 1 from app.v_payables_store x where x.entity = s.entity and app.key_part(x.invoice_no) = app.key_part(s.invoice_no) and app.same_invoice('out', s.invoice_no, s.vendor, s.amount, x.vendor, x.amount))
     and not exists (select 1 from public.pay_rows r where r.side = 'out' and r.entity = s.entity and r.no_key = app.key_part(s.invoice_no) and app.same_invoice('out', s.invoice_no, s.vendor, s.amount, r.party, r.amount));
revoke all on public.v_exp_due, public.v_pay_done, public.v_pay_missing from anon;
grant select on public.v_exp_due, public.v_pay_done, public.v_pay_missing to authenticated;

-- ---------------------------------------------------------------- 7. after each copy of the sheets: which rows are gone from the pending lists
create function app.note_pay_left() returns integer language plpgsql security definer set search_path to 'public', 'app' as $$
declare v_n integer;
begin
  create temp table _h on commit drop as
  with old as (
    select c.tab, case c.source_key when 'spf_payment_better' then 'SPF' else 'SAI' end entity, c.seen_at, c.old_cells o
      from public.sheet_row_changes c where c.source_key in ('spf_payment_better', 'sai_payment_better') and c.tab in ('M Sale', 'M Pur', 'Exp') and c.old_cells is not null),
  f as (
    select 'in' side, entity, seen_at, nullif(btrim(o ->> 1), '') kind, nullif(btrim(o ->> 2), '') person, nullif(btrim(o ->> 3), '') po_no, nullif(btrim(o ->> 4), '') invoice_no, app.sheet_date(o ->> 5) invoice_date,
           app.sheet_num(o ->> 6) credit_days, app.sheet_date(o ->> 7) due_date, nullif(btrim(o ->> 9), '') party, app.sheet_num(o ->> 10) amount, coalesce(app.sheet_num(o ->> 11), 0) received, 0::numeric tds,
           app.sheet_num(o ->> 12) pending, null::text purchased_for, null::text broker, null::text category, null::text file_url, null::text remark from old where tab = 'M Sale'
    union all
    select 'out', entity, seen_at, null, nullif(btrim(o ->> 6), ''), null, nullif(btrim(o ->> 3), ''), app.sheet_date(o ->> 4), app.sheet_num(o ->> 8), app.sheet_date(o ->> 9), nullif(btrim(o ->> 12), ''), app.sheet_num(o ->> 13),
           coalesce(app.sheet_num(o ->> 14), 0), coalesce(app.sheet_num(o ->> 15), 0), app.sheet_num(o ->> 16), nullif(btrim(o ->> 7), ''), nullif(btrim(o ->> 11), ''), null, nullif(btrim(o ->> 5), ''), nullif(btrim(o ->> 17), '') from old where tab = 'M Pur'
    union all
    select 'exp', entity, seen_at, null, null, null, nullif(btrim(o ->> 2), ''), app.sheet_date(o ->> 3), null, null, nullif(btrim(o ->> 5), ''), app.sheet_num(o ->> 6),
           coalesce(app.sheet_num(o ->> 7), 0), coalesce(app.sheet_num(o ->> 8), 0), app.sheet_num(o ->> 9), null, null, nullif(btrim(o ->> 1), ''), nullif(btrim(o ->> 4), ''), nullif(btrim(o ->> 10), '') from old where tab = 'Exp')
  select distinct on (side, k) *, app.key_part(invoice_no) no_key from (
    select f.*, case side when 'exp' then app.row_key(entity, invoice_no, party, amount, invoice_date::text) else app.due_key(entity, invoice_no, party, amount) end k from f
     where invoice_no is not null and party is not null and amount > 0) z
   order by side, k, seen_at desc;

  -- what the sheets hold now
  create temp table _c on commit drop as
    select 'in' side, entity, app.key_part(invoice_no) no_key, party, amount, app.due_key(entity, invoice_no, party, amount) k from app.v_receivables_store
    union all select 'out', entity, app.key_part(invoice_no), vendor, amount, app.due_key(entity, invoice_no, vendor, amount) from app.v_payables_store
    union all select 'exp', entity, app.key_part(invoice_no), vendor, amount, app.row_key(entity, invoice_no, vendor, amount, invoice_date::text) from app.v_exp_due_store;

  -- a corrected name or amount is still the same invoice: payments and changed cells follow it to its new key
  create temp table _m on commit drop as
    select distinct on (h.side, h.k) h.side, h.k old_k, c.k new_k, c.amount - h.amount diff from _h h join _c c on c.side = h.side and c.entity = h.entity and c.no_key = h.no_key
       and app.same_invoice(h.side, h.invoice_no, h.party, h.amount, c.party, c.amount)
     where not exists (select 1 from _c x where x.side = h.side and x.k = h.k) order by h.side, h.k, (c.amount = h.amount) desc;
  update public.pay_payments p set due_key = m.new_k, base_pending = greatest(0, p.base_pending + m.diff) from _m m where p.side = m.side and p.due_key = m.old_k;
  update public.pay_edits e set due_key = m.new_k from _m m where e.side = m.side and e.due_key = m.old_k and not exists (select 1 from public.pay_edits x where x.side = e.side and x.due_key = m.new_k and x.field = e.field);

  -- gone: not in the sheet now under any spelling, and only the last spelling of it
  insert into public.pay_rows (side, entity, kind, person, po_no, invoice_no, invoice_date, credit_days, due_date, party, amount, received, tds, pending, purchased_for, broker, category, file_url, remark, due_key, origin, left_at)
  select h.side, h.entity, h.kind, h.person, h.po_no, h.invoice_no, h.invoice_date, h.credit_days, h.due_date, h.party, h.amount, h.received, h.tds, greatest(0, coalesce(h.pending, h.amount - h.received - h.tds)), h.purchased_for, h.broker, h.category,
         case when h.file_url ~* '^https?://' then h.file_url end, h.remark, h.k, 'sheet', h.seen_at
    from _h h
   where not exists (select 1 from _c c where c.side = h.side and c.entity = h.entity and c.no_key = h.no_key and app.same_invoice(h.side, h.invoice_no, h.party, h.amount, c.party, c.amount))
     and not exists (select 1 from _h l where l.side = h.side and l.entity = h.entity and l.no_key = h.no_key and l.k <> h.k and (l.seen_at, l.k) > (h.seen_at, h.k) and app.same_invoice(h.side, h.invoice_no, h.party, h.amount, l.party, l.amount))
  on conflict (side, due_key) do update set left_at = excluded.left_at, received = excluded.received, pending = excluded.pending, kept_at = null, kept_by = null, origin = 'sheet'
     where excluded.left_at > public.pay_rows.left_at and (public.pay_rows.kept_at is null or excluded.left_at > public.pay_rows.kept_at);
  get diagnostics v_n = row_count;
  drop table _h; drop table _c; drop table _m;
  return v_n;
end $$;
revoke all on function app.note_pay_left() from public, anon, authenticated;

do $$
declare v text := pg_get_functiondef('app.refresh_sheet_stores()'::regprocedure);
begin
  if position('v_exp_due_store' in v) = 0 then
    v := replace(v, 'refresh materialized view app.v_payables_store;', E'refresh materialized view app.v_payables_store;\n  refresh materialized view app.v_exp_due_store;');
    v := replace(v, 'refresh materialized view app.sheet_tab_meta_store;', E'refresh materialized view app.sheet_tab_meta_store;\n  begin perform app.note_pay_left(); exception when others then raise warning ''paid rows not noted: %'', sqlerrm; end; -- must never stop the copy itself');
    if position('v_exp_due_store' in v) = 0 or position('note_pay_left' in v) = 0 then raise exception 'refresh_sheet_stores looks different'; end if;
    execute v;
  end if;
end $$;
select app.note_pay_left();

-- ---------------------------------------------------------------- 8. what a person can do
create function app.require_payer() returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  perform app.require_adder();
  if not app.can('money') then raise exception 'Invoices and payments are not open to your login'; end if;
end $$;

-- change one cell of a pending row
create function public.set_pay_cell(p_side text, p_key text, p_field text, p_value text) returns void language plpgsql security definer set search_path to 'public' as $$
declare v_new text := nullif(left(btrim(regexp_replace(coalesce(p_value, ''), '\s+', ' ', 'g')), 200), ''); v_base text; v_no text; v_party text; v_was numeric; v_ok text[];
begin
  perform app.require_payer();
  v_ok := case p_side when 'in' then array['kind', 'person', 'po_no', 'credit_days', 'remark', 'colour'] when 'out' then array['checked', 'person', 'purchased_for', 'credit_days', 'broker', 'tds', 'remark', 'colour'] when 'exp' then array['category', 'tds', 'remark', 'colour'] end;
  if v_ok is null or not (p_field = any (v_ok)) then raise exception 'That cell cannot be changed here'; end if;
  if p_field = 'credit_days' and v_new is not null and (v_new !~ '^\d{1,3}$' or v_new::int > 365) then raise exception 'Days is a number from 0 to 365'; end if;
  if p_field = 'tds' then v_new := coalesce(replace(v_new, ',', ''), '0'); if v_new !~ '^\d{1,9}(\.\d{1,2})?$' then raise exception 'TDS is an amount in rupees'; end if; end if;
  if p_field = 'checked' and coalesce(v_new, '') not in ('true', 'false') then raise exception 'Tick or untick'; end if;
  if p_field = 'colour' and v_new is not null and v_new not in ('red', 'green', 'none') then raise exception 'Choose red, green or no colour'; end if;
  -- what the row says without the app's changes
  select x.v, x.no, x.party into v_base, v_no, v_party from (
    select case p_field when 'kind' then s.kind when 'person' then s.salesperson when 'po_no' then s.po_no when 'credit_days' then s.credit_days::text end v, s.invoice_no no, s.party
      from app.v_receivables_store s where p_side = 'in' and app.due_key(s.entity, s.invoice_no, s.party, s.amount) = p_key
    union all
    select case p_field when 'checked' then s.checked::text when 'person' then s.buyer when 'purchased_for' then s.purchased_for when 'credit_days' then s.credit_days::text when 'broker' then s.broker when 'tds' then coalesce(s.tds, 0)::text when 'remark' then s.remark end, s.invoice_no, s.vendor
      from app.v_payables_store s where p_side = 'out' and app.due_key(s.entity, s.invoice_no, s.vendor, s.amount) = p_key
    union all
    select case p_field when 'category' then s.category when 'tds' then s.tds::text when 'remark' then s.remark end, s.invoice_no, s.vendor
      from app.v_exp_due_store s where p_side = 'exp' and app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, s.invoice_date::text) = p_key
    union all
    select case p_field when 'kind' then r.kind when 'person' then r.person when 'po_no' then r.po_no when 'credit_days' then r.credit_days::text when 'purchased_for' then r.purchased_for when 'broker' then r.broker when 'tds' then r.tds::text
                        when 'remark' then r.remark when 'category' then r.category when 'checked' then 'false' end, r.invoice_no, r.party
      from public.pay_rows r where r.side = p_side and r.due_key = p_key and r.kept_at is not null
    union all
    select case p_field when 'person' then case p_side when 'in' then e.salesperson else e.person end when 'po_no' then e.po_no when 'credit_days' then e.credit_days::numeric::text when 'purchased_for' then e.purchased_for when 'broker' then e.broker
                        when 'tds' then coalesce(e.tds, 0)::text when 'remark' then e.note when 'category' then e.category when 'checked' then 'true' end, e.doc_no, e.party
      from public.pay_entries e where e.id::text = p_key and e.kind = case p_side when 'in' then 'sales' when 'out' then 'purchase' else 'expense' end) x limit 1;
  if not found then raise exception 'That row is no longer in the list'; end if;
  if p_field = 'tds' then
    select case p_side when 'out' then (select tds from public.v_payables where due_key = p_key limit 1) else (select tds from public.v_exp_due where due_key = p_key limit 1) end into v_was;
    -- the money already marked here was counted from an amount that had the old TDS taken off
    update public.pay_payments set base_pending = greatest(0, base_pending + coalesce(v_was, 0) - v_new::numeric) where side = p_side and due_key = p_key;
  end if;
  if v_new is not distinct from v_base or (p_field = 'tds' and v_new::numeric = v_base::numeric) or (p_field = 'credit_days' and v_new::numeric = v_base::numeric) then
    delete from public.pay_edits where side = p_side and due_key = p_key and field = p_field;
  else
    insert into public.pay_edits (side, due_key, field, value, base, invoice_no, party) values (p_side, p_key, p_field, v_new, v_base, v_no, v_party)
    on conflict (side, due_key, field) do update set value = excluded.value, base = excluded.base, changed_by = excluded.changed_by, changed_at = now();
  end if;
end $$;

-- Done -> Pending ("Put back"), and the other way for a row a person had put there
create function public.keep_pay_row(p_id uuid, p_keep boolean) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform app.require_payer();
  update public.pay_rows set kept_at = case when p_keep then now() end, kept_by = case when p_keep then app.my_staff_id() end, done_by = case when p_keep then done_by else app.my_staff_id() end,
         left_at = case when p_keep then left_at else now() end where id = p_id and (kept_at is null) = p_keep;
  if not found then raise exception 'That row has moved already'; end if;
end $$;

-- an invoice of the form's log: put it on Pending, or say it is paid already
create function public.take_form_invoice(p_side text, p_doc_key text, p_paid boolean) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare m public.v_pay_missing; v_id uuid;
begin
  perform app.require_payer();
  select * into m from public.v_pay_missing where side = p_side and doc_key = p_doc_key limit 1;
  if not found then raise exception 'That invoice is on the list already'; end if;
  insert into public.pay_rows (side, entity, person, po_no, invoice_no, invoice_date, credit_days, due_date, party, amount, pending, file_url, due_key, origin, left_at, kept_at, kept_by, done_by)
  values (m.side, m.entity, m.person, m.po_no, m.invoice_no, m.invoice_date, m.credit_days, m.invoice_date + coalesce(m.credit_days, 0)::int, m.party, m.amount, m.amount, m.file_url, app.due_key(m.entity, m.invoice_no, m.party, m.amount), 'form', now(),
          case when not p_paid then now() end, case when not p_paid then app.my_staff_id() end, case when p_paid then app.my_staff_id() end)
  returning id into v_id;
  return v_id;
end $$;
create function public.untake_form_invoice(p_id uuid) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  perform app.require_payer();
  delete from public.pay_rows r where r.id = p_id and r.origin = 'form' and r.created_at > now() - interval '2 minutes' and app.my_staff_id() in (r.kept_by, r.done_by)
     and not exists (select 1 from public.pay_payments p where p.side = r.side and p.due_key = r.due_key);
  if not found then raise exception 'It is too late to undo this'; end if;
end $$;

-- money received or paid: as before, but an expense is looked up on its pending list first (the pending amount there has the advance and TDS taken off)
create or replace function public.add_pay_payment(p_side text, p_due_key text, p_amount numeric, p_paid_on date, p_note text) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare v record; v_base numeric; v_id uuid;
begin
  perform app.require_payer();
  perform pg_advisory_xact_lock(hashtext(p_side || p_due_key));
  if p_side = 'in' then
    select invoice_no, party, entity, pending, app_id, amount into v from public.v_receivables where due_key = p_due_key limit 1;
  elsif p_side = 'out' then
    select invoice_no, vendor as party, entity, pending, app_id, amount - coalesce(tds, 0) as amount into v from public.v_payables where due_key = p_due_key limit 1;
  elsif p_side = 'exp' then
    select invoice_no, vendor as party, entity, pending, app_id, amount - coalesce(tds, 0) as amount into v from public.v_exp_due where due_key = p_due_key limit 1;
    if not found then select invoice_no, vendor as party, entity, amount - coalesce(paid, 0) as pending, app_id, amount into v from public.v_expenses where due_key = p_due_key limit 1; end if;
  else
    raise exception 'Choose what was paid';
  end if;
  if not found then raise exception 'That entry is no longer in the list'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Type the amount'; end if;
  if p_amount > v.pending + 0.5 then raise exception 'That is more than is still owed'; end if;
  if p_paid_on is null or p_paid_on > app.today() or p_paid_on < app.today() - 3650 then raise exception 'Check the date'; end if;
  select max(base_pending) into v_base from public.pay_payments where side = p_side and due_key = p_due_key;
  if v_base is null then v_base := case when v.app_id is not null then v.amount else v.pending end; end if;
  insert into public.pay_payments (side, due_key, invoice_no, party, entity, amount, base_pending, paid_on, note, created_by)
  values (p_side, p_due_key, v.invoice_no, v.party, v.entity, p_amount, v_base, p_paid_on, nullif(left(btrim(coalesce(p_note, '')), 300), ''), app.my_staff_id())
  returning id into v_id;
  perform app.log_change('payment_marked', 'pay_payments', v_id, null, jsonb_build_object('side', p_side, 'invoice_no', v.invoice_no, 'party', v.party, 'amount', p_amount));
  return v_id;
end $$;

-- a payment found in the mail: book it on the invoices the person ticked, set it aside, or take either back
create function public.take_pay_mail(p_id uuid, p_lines jsonb) returns integer language plpgsql security definer set search_path to 'public' as $$
declare m public.pay_mails; l record; v_ids uuid[] := '{}'; v_sum numeric := 0;
begin
  perform app.require_payer();
  select * into m from public.pay_mails where id = p_id for update;
  if not found or m.status <> 'new' then raise exception 'That payment has been dealt with already'; end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 60 then raise exception 'Choose the invoices it pays'; end if;
  for l in select * from jsonb_to_recordset(p_lines) as x(side text, key text, amount numeric) loop
    if (m.side = 'in') <> (l.side = 'in') then raise exception 'Choose the invoices it pays'; end if;
    v_sum := v_sum + coalesce(l.amount, 0);
    v_ids := v_ids || public.add_pay_payment(l.side, l.key, l.amount, least(coalesce(m.paid_on, (m.received_at at time zone 'Asia/Kolkata')::date), app.today()), concat_ws(' ', 'From mail', case when m.reference is not null then 'UTR ' || m.reference end));
  end loop;
  if v_sum > m.amount + 1 then raise exception 'The invoices add up to more than the payment'; end if;
  update public.pay_mails set status = 'added', payments = v_ids, decided_by = app.my_staff_id(), decided_at = now() where id = p_id;
  return cardinality(v_ids);
end $$;
create function public.set_pay_mail(p_id uuid, p_back boolean) returns void language plpgsql security definer set search_path to 'public' as $$
declare m public.pay_mails; v uuid;
begin
  perform app.require_payer();
  select * into m from public.pay_mails where id = p_id for update;
  if not found then raise exception 'That payment is not in the list'; end if;
  if p_back then
    if m.status = 'new' then raise exception 'It is back already'; end if;
    foreach v in array coalesce(m.payments, '{}') loop if exists (select 1 from public.pay_payments where id = v) then perform public.remove_pay_payment(v); end if; end loop;
    update public.pay_mails set status = 'new', payments = null, decided_by = null, decided_at = null where id = p_id;
  else
    if m.status <> 'new' then raise exception 'That payment has been dealt with already'; end if;
    update public.pay_mails set status = 'aside', decided_by = app.my_staff_id(), decided_at = now() where id = p_id;
  end if;
end $$;

-- the colours the team gave the PENDING AMT cells (the coloured copy itself is for administrators only)
create function public.pay_sheet_colours(p_entity text, p_tab text) returns table (k text, colour text) language sql stable security definer set search_path to 'public' as $$
  with l as (select look from public.sheet_looks where tab = p_tab and source_key = case p_entity when 'SPF' then 'spf_payment_better' else 'sai_payment_better' end and app.can('money')),
       at as (select case p_tab when 'M Sale' then 4 when 'M Pur' then 3 else 2 end no, case p_tab when 'M Sale' then 9 when 'M Pur' then 12 else 5 end party, case p_tab when 'M Sale' then 12 when 'M Pur' then 16 else 9 end pend),
       r as (select l.look -> 'styles' st, e.v -> 1 c from l, jsonb_array_elements(l.look -> 'rows') e(v))
  select app.key_part(r.c -> at.no ->> 0) || '|' || app.key_part(r.c -> at.party ->> 0),
         r.st -> (case jsonb_typeof(r.c -> at.pend) when 'array' then (r.c -> at.pend ->> 1)::int else (r.c ->> at.pend)::int end) ->> 0
    from r, at where jsonb_typeof(r.c -> at.no) = 'array' and jsonb_typeof(r.c -> at.party) = 'array' and r.c -> at.pend is not null
$$;

do $$
declare f text;
begin
  foreach f in array array['app.require_payer()', 'public.set_pay_cell(text, text, text, text)', 'public.keep_pay_row(uuid, boolean)', 'public.take_form_invoice(text, text, boolean)', 'public.untake_form_invoice(uuid)',
                           'public.take_pay_mail(uuid, jsonb)', 'public.set_pay_mail(uuid, boolean)', 'public.pay_sheet_colours(text, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    if f not like 'app.%' then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
