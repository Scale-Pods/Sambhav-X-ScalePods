-- 1. Shared order numbers. The order form hands the same number to different customers, and the views kept only the latest line of
--    each (number, item no.), so one customer's items hid the other's. An order is now a number AND a customer (order_key).
-- 2. Archive. Orders, register trips, money rows, mill orders and documents can be taken off the screens, one or many at a time,
--    and brought back. Nothing is deleted and the Google Sheets are not touched. The list of what is archived is public.pay_hidden,
--    which already did this for money rows.

-- ================================================================ 1. one order = number + customer
create or replace view public.v_order_lines_live with (security_invoker = true) as
with d as (
  select nullif(btrim(d.cells ->> 2), '') order_no, app.party_key(d.cells ->> 7) k, nullif(btrim(d.cells ->> 11), '') sr_no,
         upper(btrim(d.cells ->> 0)) = 'TRUE' done, upper(btrim(d.cells ->> 1)) = 'TRUE' checked,
         nullif(btrim(d.cells ->> 35), '') thank_you, nullif(btrim(d.cells ->> 36), '') ongoing_message, nullif(btrim(d.cells ->> 37), '') completed_note
  from public.sheet_rows d
  where d.source_key = 'dispatch_fms' and d.tab = 'Dispatch' and d.deleted_at is null and d.row_no > 2 and nullif(btrim(d.cells ->> 2), '') is not null
), st_own as (   -- the Dispatch tab's ticks for this customer's item
  select order_no, k, sr_no, bool_or(done) done, bool_or(checked) checked, max(thank_you) thank_you, max(ongoing_message) ongoing_message, max(completed_note) completed_note
  from d group by 1, 2, 3
), st_any as (   -- by number alone, used when the number belongs to one customer (so a name corrected on one tab keeps its ticks)
  select order_no, sr_no, bool_or(done) done, bool_or(checked) checked, max(thank_you) thank_you, max(ongoing_message) ongoing_message, max(completed_note) completed_note
  from d group by 1, 2
), f as (
  select r.row_no, r.cells c, r.links l, app.sheet_ts(r.cells ->> 0) entered_at, nullif(btrim(r.cells ->> 1), '') order_no, nullif(btrim(r.cells ->> 10), '') sr_no,
         app.party_key(r.cells ->> 6) k
  from public.sheet_rows r
  where r.source_key = 'dispatch_fms' and r.tab = 'FormResponses' and r.deleted_at is null and r.row_no > 2 and nullif(btrim(r.cells ->> 1), '') is not null
), shared as (
  select order_no, count(distinct k) clients from f group by 1
), ranked as (
  select f.*, row_number() over (partition by f.order_no, f.k, f.sr_no order by f.entered_at desc nulls last, f.row_no desc) rn,
         count(*) over (partition by f.order_no, f.k, f.sr_no) submissions
  from f
)
select k.row_no, k.entered_at, k.order_no, k.sr_no, k.submissions,
       nullif(btrim(k.c ->> 2), '') salesperson, upper(nullif(btrim(k.c ->> 3), '')) company, nullif(btrim(k.c ->> 4), '') po_no,
       coalesce(app.sheet_date(k.c ->> 5), app.sheet_date_dmy(k.c ->> 5)) order_date, nullif(btrim(k.c ->> 6), '') client, nullif(btrim(k.c ->> 7), '') delivery_location,
       coalesce(app.sheet_date(k.c ->> 8), app.sheet_date_dmy(k.c ->> 8)) etd, coalesce(k.l ->> '9', nullif(btrim(k.c ->> 9), '')) po_url,
       nullif(btrim(k.c ->> 11), '') grade, nullif(btrim(k.c ->> 12), '') size, app.sheet_num(k.c ->> 13) qty, nullif(btrim(k.c ->> 14), '') unit,
       app.sheet_num(k.c ->> 15) rate, lower(nullif(btrim(k.c ->> 16), '')) material, nullif(btrim(k.c ->> 17), '') plot, nullif(btrim(k.c ->> 18), '') instructions,
       nullif(btrim(k.c ->> 19), '') people_needed, nullif(btrim(k.c ->> 20), '') weighing, nullif(btrim(k.c ->> 21), '') documents,
       nullif(btrim(k.c ->> 22), '') packing, nullif(btrim(k.c ->> 23), '') loading, nullif(btrim(k.c ->> 24), '') freight, nullif(btrim(k.c ->> 25), '') extra_charges,
       nullif(btrim(k.c ->> 26), '') transporter, nullif(btrim(k.c ->> 27), '') vehicle_no, nullif(btrim(k.c ->> 28), '') transport_terms,
       nullif(btrim(k.c ->> 29), '') tests, nullif(btrim(k.c ->> 30), '') lab, nullif(btrim(k.c ->> 31), '') inspection, nullif(btrim(k.c ->> 32), '') third_party_testing,
       nullif(btrim(k.c ->> 33), '') sample_cutting,
       coalesce(case when s.clients = 1 then a.done else o.done end, false) done,
       coalesce(case when s.clients = 1 then a.checked else o.checked end, false) checked,
       case when s.clients = 1 then a.thank_you else o.thank_you end thank_you,
       case when s.clients = 1 then a.ongoing_message else o.ongoing_message end ongoing_message,
       case when s.clients = 1 then a.completed_note else o.completed_note end completed_note,
       k.order_no || '|' || k.k as order_key
from ranked k
join shared s on s.order_no = k.order_no
left join st_own o on o.order_no = k.order_no and o.k = k.k and o.sr_no = k.sr_no
left join st_any a on a.order_no = k.order_no and a.sr_no = k.sr_no
where k.rn = 1;

create or replace view public.v_orders_live with (security_invoker = true) as
select l.order_no,
       case when l.order_no ~ '^[0-9]+$' then l.order_no::int end order_no_num,
       string_agg(distinct l.company, ' + ') company,
       (array_agg(l.salesperson order by l.row_no) filter (where l.salesperson is not null))[1] salesperson,
       (array_agg(l.po_no order by l.row_no) filter (where l.po_no is not null))[1] po_no,
       (array_agg(l.client order by l.row_no) filter (where l.client is not null))[1] client,
       (array_agg(l.delivery_location order by l.row_no) filter (where l.delivery_location is not null))[1] delivery_location,
       min(l.order_date) order_date, min(l.etd) etd, min(l.entered_at) entered_at,
       (array_agg(l.po_url order by l.row_no) filter (where l.po_url is not null))[1] po_url,
       count(*) lines, count(*) filter (where l.done) done_lines,
       case when bool_and(l.done) then 'Complete' else 'Open' end status,
       string_agg(distinct l.grade, ', ') grades, string_agg(distinct l.material, ' + ') material,
       string_agg(distinct l.transporter, ', ') transporters, string_agg(distinct l.vehicle_no, ', ') vehicles,
       bool_or(l.third_party_testing is not null and upper(l.third_party_testing) not in ('NO', 'NA', 'N/A')) has_testing,
       l.order_key
from public.v_order_lines_live l
group by l.order_no, l.order_key;

-- the stored copies hold "select *" as it was when made, so they are made again to take the new column
drop view public.v_orders;
drop view public.v_order_lines;
drop materialized view app.v_orders_store;
drop materialized view app.v_order_lines_store;
create materialized view app.v_order_lines_store as select * from public.v_order_lines_live;
create materialized view app.v_orders_store as select * from public.v_orders_live;
create index v_order_lines_store_order_no on app.v_order_lines_store (order_no);
create index v_orders_store_order_no on app.v_orders_store (order_no);
create index v_orders_store_order_date on app.v_orders_store (order_date);
revoke all on app.v_order_lines_store, app.v_orders_store from public, anon;
grant select on app.v_order_lines_store, app.v_orders_store to authenticated;

-- ================================================================ 2. the archive
alter table public.pay_hidden drop constraint if exists pay_hidden_kind_check;
alter table public.pay_hidden add constraint pay_hidden_kind_check
  check (kind in ('sales', 'purchase', 'expense', 'gpay', 'petty', 'brokerage', 'receivable', 'payable', 'order', 'trip', 'mill_po', 'document'));
alter table public.pay_hidden add column if not exists detail text, add column if not exists batch uuid;
create index if not exists pay_hidden_batch on public.pay_hidden (batch);
comment on table public.pay_hidden is 'The archive: everything taken off the screens, and what Restore brings back. (Began as removed money rows.)';
-- documents removed before there was an archive are listed in it, so they can be restored too
insert into public.pay_hidden (kind, row_key, label, created_by, created_at)
  select 'document', d.id::text, left(d.original_filename, 200), d.removed_by, d.removed_at from public.documents d where d.removed_at is not null
  on conflict (kind, row_key) do nothing;

-- ---------------------------------------------------------------- orders: _all has everything, the plain view leaves out what is archived
create view public.v_order_lines_all with (security_invoker = true) as
  select s.row_no, s.entered_at, s.order_no, s.sr_no, s.submissions, s.salesperson, s.company, s.po_no, s.order_date, s.client, s.delivery_location, s.etd, s.po_url,
         s.grade, s.size, s.qty, s.unit, s.rate, s.material, s.plot, s.instructions, s.people_needed, s.weighing, s.documents, s.packing, s.loading, s.freight,
         s.extra_charges, s.transporter, s.vehicle_no, s.transport_terms, s.tests, s.lab, s.inspection, s.third_party_testing, s.sample_cutting,
         s.done, s.checked, s.thank_you, s.ongoing_message, s.completed_note, null::uuid as app_order_id, null::uuid as app_line_id, s.order_key
    from app.v_order_lines_store s
   where (select app.is_internal())
  union all
  select 1000000000 + o.seq * 100 + l.sr_no, (o.created_at at time zone 'Asia/Kolkata'), o.order_no, l.sr_no::text, 1::bigint,
         o.salesperson, o.company, o.po_no, o.order_date, o.client, o.delivery_location, o.etd,
         case when o.file_name is not null then '/api/orders/file/' || o.id end,
         l.grade, l.size, l.qty, l.unit, l.rate, l.material, l.plot, l.instructions,
         o.people_needed, o.weighing, o.documents, o.packing, o.loading, o.freight, o.extra_charges, o.transporter, o.vehicle_no, o.transport_terms,
         o.tests, o.lab, o.inspection, o.third_party_testing, o.sample_cutting,
         l.done, false, null::text, null::text, null::text,
         o.id, l.id, o.order_no
    from public.app_orders o join public.app_order_lines l on l.order_id = o.id
   where (select app.is_internal());

create view public.v_orders_all with (security_invoker = true) as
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
   group by o.id;

create view public.v_order_lines with (security_invoker = true) as
  select * from public.v_order_lines_all a
   where not exists (select 1 from public.pay_hidden h where h.kind = 'order' and h.row_key = a.order_key);
create view public.v_orders with (security_invoker = true) as
  select * from public.v_orders_all a
   where not exists (select 1 from public.pay_hidden h where h.kind = 'order' and h.row_key = a.order_key);

-- ---------------------------------------------------------------- vehicle register
create or replace function app.trip_key(p_plot text, p_tab text, p_vehicle text, p_grade text, p_date date, p_invoice text, p_kg numeric, p_entity text)
returns text language sql immutable as $$
  select md5(concat_ws('|', p_plot, p_tab, coalesce(p_vehicle, ''), coalesce(p_grade, ''), coalesce(p_date::text, ''), coalesce(p_invoice, ''), coalesce(p_kg::text, ''), coalesce(p_entity, '')))
$$;
grant execute on function app.trip_key(text, text, text, text, date, text, numeric, text) to authenticated;

create view public.v_vehicle_register_all with (security_invoker = true) as
  select s.*, app.trip_key(s.plot, s.month_tab, s.vehicle_no, s.grade, s.dispatch_date, s.invoice_no, s.weight_kg, s.entity) as ref
    from app.v_vehicle_register_store s
   where (select app.is_internal());
create or replace view public.v_vehicle_register with (security_invoker = true) as
  select * from public.v_vehicle_register_all a
   where not exists (select 1 from public.pay_hidden h where h.kind = 'trip' and h.row_key = a.ref);

-- ---------------------------------------------------------------- mill orders
create view public.v_mill_po_lines with (security_invoker = true) as
  select l.* from public.mill_po_lines l
   where not exists (select 1 from public.pay_hidden h where h.kind = 'mill_po' and h.row_key = l.po_no);

do $$
declare v text;
begin
  foreach v in array array['v_order_lines_all', 'v_orders_all', 'v_order_lines', 'v_orders', 'v_vehicle_register_all', 'v_mill_po_lines'] loop
    execute format('revoke all on public.%I from public, anon, authenticated', v);
    execute format('grant select on public.%I to authenticated', v);
  end loop;
end $$;

-- a purchase order uploaded or typed again is wanted again
create or replace function app.mill_po_back() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.pay_hidden where kind = 'mill_po' and row_key = new.po_no;
  return null;
end $$;
drop trigger if exists mill_po_back on public.mill_po_uploads;
create trigger mill_po_back after insert on public.mill_po_uploads for each row
  when (current_setting('app.undo_batch', true) is null or current_setting('app.undo_batch', true) = '') execute function app.mill_po_back();

-- the dispatch mail does not mark an archived order as received
create or replace function app.apply_mill_receipt(p_receipt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r public.mill_receipts%rowtype;
  x record;
  l record;
  v_left numeric;
  v_take numeric;
  v_alloc jsonb := '[]'::jsonb;       -- {po, invoice, line_id, kg, ...}
  v_missed numeric := 0;
  v_tonnes numeric := 0;
  g record;
  v_done text := '';
begin
  select * into r from public.mill_receipts where id = p_receipt;
  if not found or r.status <> 'pending' or r.is_test then return; end if;
  for x in
    select nullif(split_part(coalesce(e ->> 'invoice_item', ''), '/', 1), '') as invoice_no, e ->> 'entity' as entity, app.grade_family(e ->> 'grade_text') as family,
           (e ->> 'thickness_mm')::numeric as t, (e ->> 'width_mm')::numeric as w, (e ->> 'length_mm')::numeric as len,
           (e ->> 'tonnes')::numeric * 1000 as kg, e ->> 'invoice_date' as invoice_date, e ->> 'truck_no' as truck,
           coalesce(e -> 'warnings', '[]'::jsonb)::text ~ 'already' as known
      from jsonb_array_elements(r.rows) e
  loop
    if x.known or coalesce(x.kg, 0) <= 0 or x.invoice_no is null then continue; end if;
    v_tonnes := v_tonnes + x.kg / 1000;
    -- someone already entered this invoice themselves: leave it alone
    if exists (select 1 from public.mill_invoices i where upper(i.invoice_no) = upper(x.invoice_no) and i.source = 'manual') then continue; end if;
    v_left := x.kg;
    for l in
      select p.id, p.po_no, p.size_mm, p.width_mm, p.length_mm, p.grade_raw,
             p.ordered_kg - coalesce(p.received_kg, 0) - coalesce((select sum((a ->> 'kg')::numeric) from jsonb_array_elements(v_alloc) a where (a ->> 'line_id')::uuid = p.id), 0) as open_kg
        from public.mill_po_lines p left join public.mill_po_uploads u on u.id = p.upload_id
       where x.family is not null and app.grade_family(p.grade_raw) = x.family and p.size_mm = x.t
         and (p.width_mm is null or p.width_mm = x.w) and (p.length_mm is null or p.length_mm = x.len)
         and (u.entity_code is null or x.entity is null or u.entity_code = x.entity)
         and p.ordered_kg - coalesce(p.received_kg, 0) > 0
         and not exists (select 1 from public.pay_hidden h where h.kind = 'mill_po' and h.row_key = p.po_no)
       order by (p.upload_id is null), u.po_date nulls last, u.uploaded_at, p.source_row desc
    loop
      exit when v_left <= 0;
      if l.open_kg <= 0 then continue; end if;
      v_take := least(v_left, l.open_kg);
      v_left := v_left - v_take;
      v_alloc := v_alloc || jsonb_build_object('po', l.po_no, 'invoice', x.invoice_no, 'line_id', l.id, 'kg', v_take, 'thickness_mm', l.size_mm, 'width_mm', l.width_mm,
                                               'length_mm', l.length_mm, 'grade', l.grade_raw, 'date', x.invoice_date, 'truck', x.truck);
    end loop;
    v_missed := v_missed + greatest(v_left, 0);
  end loop;

  for g in
    select a ->> 'po' as po, upper(a ->> 'invoice') as invoice, min(a ->> 'date') as invoice_date, min(a ->> 'truck') as truck,
           sum((a ->> 'kg')::numeric) as kg, jsonb_agg(a - 'po' - 'invoice' - 'date' - 'truck') as items
      from jsonb_array_elements(v_alloc) a group by 1, 2
  loop
    if exists (select 1 from public.mill_invoices i where upper(i.po_no) = upper(g.po) and upper(i.invoice_no) = g.invoice) then continue; end if;
    insert into public.mill_invoices (po_no, invoice_no, invoice_date, vehicle_no, total_kg, items, source, receipt_id)
    values (g.po, g.invoice, case when g.invoice_date ~ '^\d{4}-\d{2}-\d{2}$' then g.invoice_date::date end, nullif(left(upper(coalesce(g.truck, '')), 30), ''), g.kg, g.items, 'mail', r.id);
    update public.mill_po_lines p set received_kg = coalesce(p.received_kg, 0) + a.kg, pending_kg = p.ordered_kg - coalesce(p.received_kg, 0) - a.kg
      from (select (e ->> 'line_id')::uuid as line_id, sum((e ->> 'kg')::numeric) as kg from jsonb_array_elements(g.items) e group by 1) a where p.id = a.line_id;
    v_done := v_done || case when v_done = '' then '' else '; ' end || 'PO ' || g.po || ': ' || round(g.kg)::text || ' kg';
    insert into public.audit_log (actor_type, action, table_name, after_data) values ('system', 'mill_received_from_mail', 'mill_invoices', jsonb_build_object('po_no', g.po, 'invoice_no', g.invoice, 'kg', g.kg));
  end loop;

  if v_tonnes > 0 then
    insert into public.notifications (kind, title, body, href)
    values ('mill_mail', 'Mill mail: ' || round(v_tonnes, 2)::text || ' t dispatched',
            concat_ws('. ', case when v_done <> '' then 'Marked received: ' || v_done end,
                            case when v_missed > 0 then round(v_missed)::text || ' kg did not match an open order' end,
                            'Approve the mail to add the plates to stock'),
            case when v_done <> '' then '/mill-orders' else '/mail/dispatch' end);
  end if;
end $$;
revoke all on function app.apply_mill_receipt(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- money lists: a row entered in the app is archived like any other, not deleted
create or replace view public.v_sales_invoices with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(s.entity, s.invoice_no, s.client, s.amount, s.invoice_date::text) as ref,
         app.doc_key(s.entity, s.invoice_no, s.client) as doc_key, null::text as file_url
    from app.v_sales_invoices_store s
   where (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind = 'sales' and h.row_key = app.row_key(s.entity, s.invoice_no, s.client, s.amount, s.invoice_date::text))
     and not exists (select 1 from public.pay_entries e where e.kind = 'sales' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.client)
                        and not exists (select 1 from public.pay_hidden x where x.kind = 'sales' and x.row_key = e.id::text))
  union all
  select e.entity, 1000000000 + e.seq, (e.created_at at time zone 'Asia/Kolkata'), e.doc_no, e.doc_date, e.party, e.salesperson, e.po_no, e.credit_days::numeric, e.amount,
         st.full_name, null::text, null::text, e.transporter, app.fy_label(e.doc_date), e.doc_date + coalesce(e.credit_days, 0), 1::bigint, 1::bigint, false,
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party), case when e.file_name is not null then '/api/payments/file/' || e.id end
    from public.pay_entries e left join public.staff st on st.id = e.created_by
   where e.kind = 'sales' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden x where x.kind = 'sales' and x.row_key = e.id::text);

create or replace view public.v_purchase_invoices with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, s.invoice_date::text) as ref,
         app.doc_key(s.entity, s.invoice_no, s.vendor) as doc_key
    from app.v_purchase_invoices_store s
   where (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind = 'purchase' and h.row_key = app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, s.invoice_date::text))
     and not exists (select 1 from public.pay_entries e where e.kind = 'purchase' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.vendor)
                        and not exists (select 1 from public.pay_hidden x where x.kind = 'purchase' and x.row_key = e.id::text))
  union all
  select e.entity, 1000000000 + e.seq, (e.created_at at time zone 'Asia/Kolkata'), e.doc_no, e.doc_date, e.party, e.credit_days::numeric, e.amount, null::text, e.broker,
         e.person, e.purchased_for, case when e.file_name is not null then '/api/payments/file/' || e.id end, e.weight, e.rate, e.unit, null::numeric, e.tds,
         app.fy_label(e.doc_date), e.doc_date + coalesce(e.credit_days, 0), 1::bigint, 1::bigint,
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party)
    from public.pay_entries e
   where e.kind = 'purchase' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden x where x.kind = 'purchase' and x.row_key = e.id::text);

create or replace view public.v_expenses with (security_invoker = true) as
  with paid as (select due_key, sum(amount) as paid from public.pay_payments where side = 'exp' group by due_key)
  select s.*, null::uuid as app_id, app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, coalesce(s.invoice_date::text, s.entered_at::text)) as ref,
         app.doc_key(s.entity, s.invoice_no, s.vendor) as doc_key,
         app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, coalesce(s.invoice_date::text, s.entered_at::text)) as due_key, p.paid
    from app.v_expenses_store s
    left join paid p on p.due_key = app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, coalesce(s.invoice_date::text, s.entered_at::text))
   where (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind = 'expense' and h.row_key = app.row_key(s.entity, s.invoice_no, s.vendor, s.amount, coalesce(s.invoice_date::text, s.entered_at::text)))
     and not exists (select 1 from public.pay_entries e where e.kind = 'expense' and e.doc_no is not null and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.vendor)
                        and not exists (select 1 from public.pay_hidden x where x.kind = 'expense' and x.row_key = e.id::text))
  union all
  select e.entity, 1000000000 + e.seq, (e.created_at at time zone 'Asia/Kolkata'), e.category, e.doc_no, e.doc_date, e.party, e.amount, e.tds, null::text,
         case when e.file_name is not null then '/api/payments/file/' || e.id end, app.fy_label(e.doc_date),
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party), e.id::text, p.paid
    from public.pay_entries e left join paid p on p.due_key = e.id::text
   where e.kind = 'expense' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden x where x.kind = 'expense' and x.row_key = e.id::text);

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
     and not exists (select 1 from public.pay_entries e where e.kind = 'sales' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.party)
                        and not exists (select 1 from public.pay_hidden x where x.kind = 'sales' and x.row_key = e.id::text))
  union all
  select e.entity, 1000000000 + e.seq, null::text, e.salesperson, e.po_no, e.doc_no, e.doc_date, e.credit_days::numeric, e.doc_date + coalesce(e.credit_days, 0), e.party, e.amount,
         coalesce(p.paid, 0)::numeric, greatest(0, e.amount - coalesce(p.paid, 0))::numeric,
         greatest(0, current_date - (e.doc_date + coalesce(e.credit_days, 0))),
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party), e.id::text
    from public.pay_entries e left join paid p on p.due_key = e.id::text
   where e.kind = 'sales' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind in ('receivable', 'sales') and h.row_key = e.id::text);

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
     and not exists (select 1 from public.pay_entries e where e.kind = 'purchase' and app.doc_key(e.entity, e.doc_no, e.party) = app.doc_key(s.entity, s.invoice_no, s.vendor)
                        and not exists (select 1 from public.pay_hidden x where x.kind = 'purchase' and x.row_key = e.id::text))
  union all
  select e.entity, 1000000000 + e.seq, true, e.doc_no, e.doc_date, case when e.file_name is not null then '/api/payments/file/' || e.id end, null::text, e.purchased_for,
         e.credit_days::numeric, e.doc_date + coalesce(e.credit_days, 0), e.broker, e.party, e.amount, 0::numeric, coalesce(e.tds, 0),
         greatest(0, e.amount - coalesce(e.tds, 0) - coalesce(p.paid, 0))::numeric, e.note,
         greatest(0, current_date - (e.doc_date + coalesce(e.credit_days, 0))),
         e.id, e.id::text, app.doc_key(e.entity, e.doc_no, e.party), e.id::text
    from public.pay_entries e left join paid p on p.due_key = e.id::text
   where e.kind = 'purchase' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden h where h.kind in ('payable', 'purchase') and h.row_key = e.id::text);

create or replace view public.v_gpay_payments with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(null, s.description, s.for_whom, s.amount, s.entered_at::text) as ref
    from app.v_gpay_payments_store s
   where (select app.is_internal()) and not exists (select 1 from public.pay_hidden h where h.kind = 'gpay' and h.row_key = app.row_key(null, s.description, s.for_whom, s.amount, s.entered_at::text))
  union all
  select 1000000000 + e.seq, e.doc_date::timestamp, e.category, e.party, e.amount, e.person, case when e.file_name is not null then '/api/payments/file/' || e.id end,
         app.fy_label(e.doc_date), e.id, e.id::text
    from public.pay_entries e where e.kind = 'gpay' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden x where x.kind = 'gpay' and x.row_key = e.id::text);

create or replace view public.v_petty_expenses with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(null, s.what, s.who, s.amount, s.entered_at::text) as ref
    from app.v_petty_expenses_store s
   where (select app.is_internal()) and not exists (select 1 from public.pay_hidden h where h.kind = 'petty' and h.row_key = app.row_key(null, s.what, s.who, s.amount, s.entered_at::text))
  union all
  select 1000000000 + e.seq, e.doc_date::timestamp, e.person, e.category, e.amount, case when e.file_name is not null then '/api/payments/file/' || e.id end,
         app.fy_label(e.doc_date), e.id, e.id::text
    from public.pay_entries e where e.kind = 'petty' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden x where x.kind = 'petty' and x.row_key = e.id::text);

create or replace view public.v_brokerage with (security_invoker = true) as
  select s.*, null::uuid as app_id, app.row_key(s.entity, s.broker, s.party, s.basic_amount, s.entry_date::text) as ref, null::text as file_url
    from app.v_brokerage_store s
   where (select app.is_internal()) and not exists (select 1 from public.pay_hidden h where h.kind = 'brokerage' and h.row_key = app.row_key(s.entity, s.broker, s.party, s.basic_amount, s.entry_date::text))
  union all
  select e.entity, 1000000000 + e.seq, e.doc_date, e.party, e.broker, e.weight, e.rate, e.unit, e.amount, e.id, e.id::text,
         case when e.file_name is not null then '/api/payments/file/' || e.id end
    from public.pay_entries e where e.kind = 'brokerage' and (select app.is_internal())
     and not exists (select 1 from public.pay_hidden x where x.kind = 'brokerage' and x.row_key = e.id::text);

-- ---------------------------------------------------------------- archive, restore, undo
-- p_rows: [{ref, doc, label, detail}]. A large selection comes in parts with the same p_batch, so one Undo takes it all back.
create or replace function public.archive_rows(p_kind text, p_rows jsonb, p_batch uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid := coalesce(p_batch, gen_random_uuid());
  r record;
  v_done integer := 0;
  v_skipped integer := 0;
begin
  perform app.require_remover();
  if p_kind is null or p_kind not in ('sales', 'purchase', 'expense', 'gpay', 'petty', 'brokerage', 'receivable', 'payable', 'order', 'trip', 'mill_po', 'document') then
    raise exception 'Nothing to archive';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 5000 then raise exception 'Choose what to archive'; end if;
  if exists (select 1 from jsonb_to_recordset(p_rows) as x(ref text) where coalesce(length(x.ref), 0) not between 1 and 300) then raise exception 'Nothing to archive'; end if;
  if p_kind = 'document' then
    -- a document that stock or another record was made from stays
    for r in select * from jsonb_to_recordset(p_rows) as x(ref text, label text, detail text) loop
      begin
        perform public.remove_document(r.ref::uuid);
        insert into public.pay_hidden (kind, row_key, label, detail, created_by, batch)
        values ('document', r.ref, left(r.label, 200), left(r.detail, 200), app.my_staff_id(), v_batch) on conflict (kind, row_key) do nothing;
        v_done := v_done + 1;
      exception when others then
        v_skipped := v_skipped + 1;
      end;
    end loop;
  else
    insert into public.pay_hidden (kind, row_key, doc_key, label, detail, created_by, batch)
    select p_kind, x.ref, nullif(x.doc, ''), left(x.label, 200), left(x.detail, 200), app.my_staff_id(), v_batch
      from jsonb_to_recordset(p_rows) as x(ref text, doc text, label text, detail text)
    on conflict (kind, row_key) do nothing;
    get diagnostics v_done = row_count;
  end if;
  if v_done > 0 then
    perform app.log_change('archived', 'pay_hidden', v_batch, null, jsonb_build_object('kind', p_kind, 'count', v_done));
  end if;
  return jsonb_build_object('batch', v_batch, 'done', v_done, 'skipped', v_skipped);
end $$;

create or replace function public.restore_rows(p_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare v_n integer;
begin
  perform app.require_remover();
  update public.documents d set removed_at = null, removed_by = null
    from public.pay_hidden h where h.id = any (p_ids) and h.kind = 'document' and d.id::text = h.row_key;
  delete from public.pay_hidden where id = any (p_ids);
  get diagnostics v_n = row_count;
  if v_n > 0 then
    perform app.log_change('restored', 'pay_hidden', gen_random_uuid(), null, jsonb_build_object('count', v_n));
  end if;
  return v_n;
end $$;

-- the Undo button: only your own, just archived
create or replace function public.restore_batch(p_batch uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare v_ids uuid[];
begin
  perform app.require_remover();
  select array_agg(id) into v_ids from public.pay_hidden where batch = p_batch and created_by = app.my_staff_id();
  if v_ids is null then raise exception 'There is nothing to undo'; end if;
  return public.restore_rows(v_ids);
end $$;

do $$
declare f text;
begin
  foreach f in array array['archive_rows(text, jsonb, uuid)', 'restore_rows(uuid[])', 'restore_batch(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
