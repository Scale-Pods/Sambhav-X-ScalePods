-- Customer orders can be typed into the app, with the same fields as the Dispatch FMS order form.
--
-- The sheet is still copied in and is never written to. Orders added here sit in their own two tables and the order views put them
-- together with the sheet's orders. Their numbers start with APP-, so they can never clash with a number from the order form.

create table if not exists public.app_orders (
  id                   uuid primary key default gen_random_uuid(),
  seq                  serial,
  order_no             text not null unique,
  company              text not null check (company in ('SPF', 'SAI')),
  salesperson          text not null,
  po_no                text,
  order_date           date not null,
  client               text not null,
  delivery_location    text,
  etd                  date,
  people_needed        text,
  weighing             text,
  documents            text,
  packing              text,
  loading              text,
  freight              text,
  extra_charges        text,
  transporter          text,
  vehicle_no           text,
  transport_terms      text,
  tests                text,
  lab                  text,
  inspection           text,
  third_party_testing  text,
  sample_cutting       text,
  file_name            text,
  file_mime            text,
  file_bytes           bytea,
  created_by           uuid references public.staff (id),
  created_at           timestamptz not null default now()
);

create table if not exists public.app_order_lines (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.app_orders (id) on delete cascade,
  sr_no        integer not null,
  grade        text not null,
  size         text not null,
  qty          numeric(14, 3) not null check (qty > 0),
  unit         text not null,
  rate         numeric(14, 2),
  material     text check (material in ('stock', 'purchase')),
  plot         text,
  instructions text,
  done         boolean not null default false,
  done_at      timestamptz,
  done_by      uuid references public.staff (id),
  unique (order_id, sr_no)
);

do $$
declare t text;
begin
  foreach t in array array['app_orders', 'app_order_lines'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists internal_read on public.%I', t);
    execute format('create policy internal_read on public.%I for select to authenticated using ((select app.is_internal()))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- the order views: the sheet's orders and the app's own
-- New columns go at the end: app_order_id (and app_line_id), set only for an order entered here.
create or replace view public.v_order_lines with (security_invoker = true) as
  select s.*, null::uuid as app_order_id, null::uuid as app_line_id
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
         o.id, l.id
    from public.app_orders o join public.app_order_lines l on l.order_id = o.id
   where (select app.is_internal());

create or replace view public.v_orders with (security_invoker = true) as
  select s.*, null::uuid as app_order_id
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
         o.id
    from public.app_orders o join public.app_order_lines l on l.order_id = o.id
   where (select app.is_internal())
   group by o.id;

-- ---------------------------------------------------------------- enter, mark, remove
create or replace function public.save_app_order(p jsonb, p_file_name text, p_file_mime text, p_file_base64 text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_company text := nullif(p ->> 'company', '');
  v_client text := nullif(left(btrim(coalesce(p ->> 'client', '')), 160), '');
  v_sales text := nullif(left(btrim(coalesce(p ->> 'salesperson', '')), 80), '');
  v_po text := nullif(left(btrim(coalesce(p ->> 'po_no', '')), 80), '');
  v_date date := nullif(p ->> 'order_date', '')::date;
  v_etd date := nullif(p ->> 'etd', '')::date;
  v_lines jsonb := p -> 'lines';
  v_file boolean := coalesce(p_file_base64, '') <> '';
  v_same text;
  v_seq integer;
  v_id uuid;
begin
  perform app.require_adder();
  if v_company is null or v_company not in ('SPF', 'SAI') then raise exception 'Choose the company'; end if;
  if v_sales is null then raise exception 'Type who is handling the order'; end if;
  if v_client is null then raise exception 'Type the customer name'; end if;
  if v_date is null or v_date < date '2012-01-01' or v_date > current_date + 366 then raise exception 'Check the order date'; end if;
  if v_etd is not null and (v_etd < date '2012-01-01' or v_etd > current_date + 1100) then raise exception 'Check the delivery date'; end if;
  if jsonb_typeof(v_lines) is distinct from 'array' or jsonb_array_length(v_lines) not between 1 and 60 then raise exception 'Add at least one item'; end if;
  if exists (select 1 from (select btrim(coalesce(e ->> 'grade', '')) grade, btrim(coalesce(e ->> 'size', '')) size, coalesce(nullif(e ->> 'qty', '')::numeric, 0) qty,
                                   btrim(coalesce(e ->> 'unit', '')) unit, coalesce(nullif(e ->> 'rate', '')::numeric, 0) rate, coalesce(e ->> 'material', '') material
                              from jsonb_array_elements(v_lines) e) x
              where x.grade = '' or x.size = '' or x.qty <= 0 or x.qty > 100000000 or x.unit = '' or x.rate < 0 or x.rate > 100000000
                 or x.material not in ('', 'stock', 'purchase')) then
    raise exception 'Every item needs a grade, a size, a quantity and a unit';
  end if;
  if length(p_file_base64) > 8000000 then raise exception 'The file is too large'; end if;
  -- the same customer and PO number is already an order (typed here before, or sent in the order form): ask before counting it twice
  if coalesce(p ->> 'anyway', '') <> 'true' and v_po ~ '[0-9]' then
    select v.order_no into v_same from public.v_orders v
     where app.norm_text(v.po_no) = app.norm_text(v_po) and app.party_key(v.client) = app.party_key(v_client) limit 1;
    if v_same is not null then raise exception 'Order % already has this customer and PO number', v_same; end if;
  end if;

  v_seq := nextval(pg_get_serial_sequence('public.app_orders', 'seq'));
  insert into public.app_orders (seq, order_no, company, salesperson, po_no, order_date, client, delivery_location, etd,
         people_needed, weighing, documents, packing, loading, freight, extra_charges, transporter, vehicle_no, transport_terms,
         tests, lab, inspection, third_party_testing, sample_cutting, file_name, file_mime, file_bytes, created_by)
  select v_seq, 'APP-' || v_seq, v_company, v_sales, v_po, v_date, v_client, nullif(left(btrim(coalesce(p ->> 'delivery_location', '')), 160), ''), v_etd,
         t.people_needed, t.weighing, t.documents, t.packing, t.loading, t.freight, t.extra_charges, t.transporter, t.vehicle_no, t.transport_terms,
         t.tests, t.lab, t.inspection, t.third_party_testing, t.sample_cutting,
         case when v_file then left(p_file_name, 200) end, case when v_file then left(p_file_mime, 120) end, case when v_file then decode(p_file_base64, 'base64') end,
         app.my_staff_id()
    from (select nullif(left(btrim(coalesce(p ->> 'people_needed', '')), 200), '') people_needed, nullif(left(btrim(coalesce(p ->> 'weighing', '')), 60), '') weighing,
                 nullif(left(btrim(coalesce(p ->> 'documents', '')), 300), '') documents, nullif(left(btrim(coalesce(p ->> 'packing', '')), 120), '') packing,
                 nullif(left(btrim(coalesce(p ->> 'loading', '')), 120), '') loading, nullif(left(btrim(coalesce(p ->> 'freight', '')), 120), '') freight,
                 nullif(left(btrim(coalesce(p ->> 'extra_charges', '')), 120), '') extra_charges, nullif(left(btrim(coalesce(p ->> 'transporter', '')), 120), '') transporter,
                 nullif(left(btrim(coalesce(p ->> 'vehicle_no', '')), 80), '') vehicle_no, nullif(left(btrim(coalesce(p ->> 'transport_terms', '')), 80), '') transport_terms,
                 nullif(left(btrim(coalesce(p ->> 'tests', '')), 120), '') tests, nullif(left(btrim(coalesce(p ->> 'lab', '')), 120), '') lab,
                 nullif(left(btrim(coalesce(p ->> 'inspection', '')), 40), '') inspection, nullif(left(btrim(coalesce(p ->> 'third_party_testing', '')), 40), '') third_party_testing,
                 nullif(left(btrim(coalesce(p ->> 'sample_cutting', '')), 40), '') sample_cutting) t
  returning id into v_id;

  insert into public.app_order_lines (order_id, sr_no, grade, size, qty, unit, rate, material, plot, instructions)
  select v_id, e.n::int, left(btrim(e.x ->> 'grade'), 90), left(btrim(e.x ->> 'size'), 160), (e.x ->> 'qty')::numeric, left(btrim(e.x ->> 'unit'), 20),
         nullif(e.x ->> 'rate', '')::numeric, nullif(e.x ->> 'material', ''), nullif(left(btrim(coalesce(e.x ->> 'plot', '')), 40), ''),
         nullif(left(btrim(coalesce(e.x ->> 'instructions', '')), 500), '')
    from jsonb_array_elements(v_lines) with ordinality e(x, n);

  perform app.log_change('order_added', 'app_orders', v_id, null, p);
  return 'APP-' || v_seq;
end $$;

create or replace function public.set_app_order_line_sent(p_line uuid, p_done boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_before boolean;
begin
  perform app.require_adder();
  select done into v_before from public.app_order_lines where id = p_line for update;
  if not found then raise exception 'No such item'; end if;
  update public.app_order_lines set done = p_done, done_at = case when p_done then now() end, done_by = case when p_done then app.my_staff_id() end where id = p_line;
  perform app.log_change('order_line_sent', 'app_order_lines', p_line, jsonb_build_object('sent', v_before), jsonb_build_object('sent', p_done));
end $$;

-- the transporter and vehicle are usually not known when the order is taken
create or replace function public.set_app_order_transport(p_order uuid, p_transporter text, p_vehicle text)
returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform app.require_adder();
  select jsonb_build_object('transporter', transporter, 'vehicle_no', vehicle_no) into v_before from public.app_orders where id = p_order for update;
  if v_before is null then raise exception 'No such order'; end if;
  update public.app_orders set transporter = nullif(left(btrim(coalesce(p_transporter, '')), 120), ''), vehicle_no = nullif(left(btrim(coalesce(p_vehicle, '')), 80), '')
   where id = p_order;
  perform app.log_change('order_transport', 'app_orders', p_order, v_before, jsonb_build_object('transporter', p_transporter, 'vehicle_no', p_vehicle));
end $$;

create or replace function public.remove_app_order(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform app.require_remover();
  select (to_jsonb(o) - 'file_bytes') || jsonb_build_object('lines', (select jsonb_agg(to_jsonb(l) order by l.sr_no) from public.app_order_lines l where l.order_id = o.id))
    into v_before from public.app_orders o where o.id = p_id;
  if v_before is null then raise exception 'No such order'; end if;
  perform app.log_change('order_removed', 'app_orders', p_id, v_before);
  delete from public.app_orders where id = p_id;
end $$;

-- ---------------------------------------------------------------- remove and undo now cover orders too
do $$
declare t text;
begin
  foreach t in array array['app_orders', 'app_order_lines'] loop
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
    when 'app_order' then perform public.remove_app_order(p_id::uuid);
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
             case when op = 'delete' and tbl in ('public.mill_po_uploads', 'public.gst_return_files', 'public.pay_entries', 'public.app_orders') then 0 else 1 end,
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
  foreach f in array array['save_app_order(jsonb, text, text, text)', 'set_app_order_line_sent(uuid, boolean)', 'set_app_order_transport(uuid, text, text)',
                           'remove_app_order(uuid)', 'remove_with_undo(text, text)', 'undo_remove(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
