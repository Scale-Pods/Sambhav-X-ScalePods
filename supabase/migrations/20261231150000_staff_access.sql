-- Staff logins and what each person can see, all set from the front end (meeting of 24 Dec 2026).
--
--   * staff.sections: which parts of the app a person sees. Empty (null) means every part. The owner and administrators always see all.
--   * market_staff_areas: the states and towns whose Market companies a person sees, on top of companies assigned to them one by one.
--   * The limits are enforced here, in the row rules and views, so they hold for every screen, download and Digital Brain lookup.
--   * Logins are created by an administrator in the app. A new account is no longer linked to a staff member just because the
--     e-mail matches (public sign-up is switched on in the sign-in service).

alter table public.staff add column if not exists sections text[];
alter table public.staff drop constraint if exists staff_sections_known;
alter table public.staff add constraint staff_sections_known
  check (sections is null or sections <@ array['stock', 'mill', 'orders', 'money', 'tally', 'mail', 'market', 'documents', 'assistant']::text[]);
create unique index if not exists staff_email_once on public.staff (lower(email)) where email is not null;

drop trigger if exists link_staff_on_signup on auth.users;
drop function if exists app.link_staff_on_signup();

create table if not exists public.market_staff_areas (
  id         uuid primary key default gen_random_uuid(),
  staff_id   uuid not null references public.staff (id) on delete cascade,
  state      text not null,
  city       text,                                   -- null: every town of the state
  created_at timestamptz not null default now()
);
create unique index if not exists market_staff_areas_once on public.market_staff_areas (staff_id, state, coalesce(city, ''));
alter table public.market_staff_areas enable row level security;
revoke all on public.market_staff_areas from anon, authenticated;
grant select on public.market_staff_areas to authenticated;
drop policy if exists own_or_admin on public.market_staff_areas;
create policy own_or_admin on public.market_staff_areas for select to authenticated
  using ((select app.is_admin()) or staff_id = (select app.my_staff_id()));

-- ---------------------------------------------------------------- may this person see this part? ('a,b' = either of them)
create or replace function app.can(p_area text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when s.role in ('owner', 'admin') then true
      when s.role in ('approver', 'accounts', 'sales', 'office', 'viewer') then s.sections is null or s.sections && string_to_array(p_area, ',')
      else false
    end
    from public.staff s where s.auth_user_id = auth.uid() and s.active limit 1), false)
$$;
revoke all on function app.can(text) from public, anon;
grant execute on function app.can(text) to authenticated;

create or replace function app.can_read_documents()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(app.my_role() in ('owner', 'admin', 'approver', 'accounts', 'sales', 'office'), false) and app.can('documents')
$$;

create or replace function app.can_see_book(p_book uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when app.can('stock') then true
    when app.my_role() = 'partner_rs' then exists (select 1 from public.stock_books b where b.id = p_book and b.partner_visible)
    else false
  end
$$;

-- ---------------------------------------------------------------- row rules: "any staff login" becomes "a login with this part"
do $$
declare
  m record;
  p record;
  v_done integer;
begin
  for m in select * from (values
    ('app_orders', 'orders'), ('app_order_lines', 'orders'), ('order_files', 'orders'), ('order_hand_status', 'orders'), ('order_dispatches', 'orders'),
    ('orders', 'orders'), ('order_lines', 'orders'), ('order_line_testing', 'orders'), ('order_crm_events', 'orders'), ('dispatches', 'orders'), ('dispatch_lines', 'orders'),
    ('brokerage_entries', 'money'), ('pay_entries', 'money'), ('pay_payments', 'money'), ('purchase_invoices', 'money'), ('purchase_invoice_lines', 'money'),
    ('sales_invoices', 'money'), ('sales_invoice_lines', 'money'), ('sales_invoice_workflow', 'money'), ('sales_targets', 'money'), ('payment_reminders', 'money'),
    ('invoice_paperwork', 'money,tally'), ('customer_contacts', 'money,mail'),
    ('tally_companies', 'tally'), ('tally_ledgers', 'tally'), ('tally_outstanding_bills', 'tally'), ('tally_stock_items', 'tally'), ('tally_sync_requests', 'tally'),
    ('tally_sync_runs', 'tally'), ('tally_voucher_items', 'tally'), ('tally_vouchers', 'tally'), ('gst_return_files', 'tally'), ('gst_return_lines', 'tally'),
    ('mill_po_uploads', 'mill'), ('mill_po_lines', 'mill'), ('mill_invoices', 'mill'), ('vehicle_weight_log', 'mill'),
    ('mill_mails', 'mill,mail'), ('mill_receipts', 'mill,mail'), ('mill_receipt_lines', 'mill,mail'),
    ('client_profiles', 'mail'), ('quotations', 'mail'), ('quotation_lines', 'mail'), ('quotation_outcomes', 'mail'), ('whatsapp_messages', 'mail'), ('whatsapp_templates', 'mail'),
    ('lots', 'stock'), ('stock_movements', 'stock'), ('lot_costs', 'stock'), ('lot_status_events', 'stock'), ('lot_certificates', 'stock'), ('exceptions', 'stock'),
    ('ownership_clashes', 'stock'), ('stock_forecast_rules', 'stock'), ('count_sessions', 'stock'), ('count_lines', 'stock'), ('count_window_movements', 'stock'),
    ('certificates', 'stock,documents'), ('extraction_runs', 'documents')
  ) as t(tbl, area) loop
    v_done := 0;
    for p in select policyname, qual from pg_policies where schemaname = 'public' and tablename = m.tbl and cmd = 'SELECT' and qual like '%app.is_internal()%' loop
      execute format('alter policy %I on public.%I using (%s)', p.policyname, m.tbl, replace(p.qual, 'app.is_internal()', format('app.can(%L)', m.area)));
      v_done := v_done + 1;
    end loop;
    if v_done = 0 then raise exception 'No rule changed for %', m.tbl; end if;
  end loop;

  -- the order, money and mail lists are views over stored copies of the sheets: the same change inside the view
  for m in select * from (values
    ('v_orders_all', 'orders'), ('v_order_lines_all', 'orders'), ('v_vehicle_register_all', 'orders'),
    ('v_brokerage', 'money'), ('v_expenses', 'money'), ('v_gpay_payments', 'money'), ('v_pay_summary', 'money'), ('v_payables', 'money'),
    ('v_petty_expenses', 'money'), ('v_purchase_invoices', 'money'), ('v_receivables', 'money'), ('v_sales_invoices', 'money'),
    ('v_leads', 'mail'), ('v_mail_clients', 'mail'), ('v_mail_inbox', 'mail'), ('v_quotations', 'mail')
  ) as t(view, area) loop
    declare
      v_def text := pg_get_viewdef(('public.' || m.view)::regclass, true);
    begin
      if position('app.is_internal()' in v_def) = 0 then raise exception 'No rule found in %', m.view; end if;
      execute format('create or replace view public.%I with (security_invoker = true) as %s', m.view,
                     rtrim(replace(v_def, 'app.is_internal()', format('app.can(%L)', m.area)), ';'));
    end;
  end loop;

  -- mail: a mailbox given to someone shows only if they have the Mail part
  for p in select tablename, policyname, qual from pg_policies where schemaname = 'public' and tablename in ('mail_threads', 'mailboxes') and cmd = 'SELECT' loop
    if position('app.can(' in p.qual) = 0 then
      execute format('alter policy %I on public.%I using ((select app.can(%L)) and (%s))', p.policyname, p.tablename,
                     case p.tablename when 'mailboxes' then 'mail,mill' else 'mail' end, p.qual);
    end if;
  end loop;

  for p in select policyname, qual from pg_policies where schemaname = 'public' and tablename = 'notifications' and cmd = 'SELECT' loop
    execute format('alter policy %I on public.notifications using ((%s) and (kind <> ''mill_mail'' or (select app.can(''mill,mail''))))', p.policyname, p.qual);
  end loop;
end $$;

-- ---------------------------------------------------------------- Market: own companies, plus the states and towns given to a person
drop policy if exists market_read on public.market_companies;
create policy market_read on public.market_companies for select to authenticated using (
  (select app.is_admin())
  or ((select app.can('market')) and (
        assigned_to = (select app.my_staff_id())
     or state in (select a.state from public.market_staff_areas a where a.staff_id = (select app.my_staff_id()) and a.city is null)
     or (state, city) in (select a.state, a.city from public.market_staff_areas a where a.staff_id = (select app.my_staff_id()) and a.city is not null)
  )));

-- what Tally knows about the Market companies (customer, supplier, billed), for people who have Market but not the Tally part
create or replace function public.market_tally()
returns table (gstin text, bills integer, billed numeric, last_bill date, bought boolean, in_books boolean)
language sql stable security definer set search_path = public as $$
  with m as (select c.gstin from public.market_companies c where app.can('market')),
  sales as (
    select upper(btrim(v.party_gstin)) as g, count(*)::int as bills, sum(abs(v.amount)) as billed, max(v.voucher_date) as last_bill
      from public.tally_vouchers v
     where v.voucher_type = 'Sales' and v.deleted_at is null and not coalesce(v.is_cancelled, false) and v.party_gstin is not null
     group by 1),
  bought as (
    select distinct upper(btrim(v.party_gstin)) as g from public.tally_vouchers v
     where v.voucher_type = 'Purchase' and v.deleted_at is null and not coalesce(v.is_cancelled, false) and v.party_gstin is not null),
  books as (select distinct upper(btrim(l.gstin)) as g from public.tally_ledgers l where l.deleted_at is null and l.gstin is not null)
  select m.gstin, s.bills, s.billed, s.last_bill, b.g is not null, k.g is not null
    from m
    left join sales s on s.g = m.gstin
    left join bought b on b.g = m.gstin
    left join books k on k.g = m.gstin
   where s.g is not null or b.g is not null or k.g is not null
$$;
revoke all on function public.market_tally() from public, anon;
grant execute on function public.market_tally() to authenticated;

create or replace function public.market_log(p_company uuid, p_status text, p_next date, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  c record;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 1000), '');
begin
  select assigned_to, state, city into c from public.market_companies where id = p_company for update;
  if not found then raise exception 'No such company'; end if;
  -- coalesce: a company assigned to nobody must not slip through as "unknown"
  if not (app.is_admin() or coalesce(app.can('market') and app.my_role()::text <> 'viewer' and (
            c.assigned_to = app.my_staff_id()
            or exists (select 1 from public.market_staff_areas a where a.staff_id = app.my_staff_id() and a.state = c.state and (a.city is null or a.city = c.city))), false)) then
    raise exception 'This company is not assigned to you';
  end if;
  if p_status not in ('not_contacted', 'called', 'meeting_fixed', 'quotation_sent', 'negotiating', 'converted', 'not_interested') then
    raise exception 'Choose a status';
  end if;
  update public.market_companies set status = p_status, next_date = p_next, updated_at = now() where id = p_company;
  insert into public.market_notes (company_id, staff_id, status, next_date, note) values (p_company, app.my_staff_id(), p_status, p_next, v_note);
end $$;

-- the mailbox counts, a function that reads the mail tables itself
do $$
declare v_def text := pg_get_functiondef('app.mail_summary()'::regprocedure);
begin
  if position('app.is_internal()' in v_def) = 0 then raise exception 'No rule found in mail_summary'; end if;
  execute replace(v_def, 'app.is_internal()', 'app.can(''mail'')');
end $$;

-- the Tally status screen
do $$
declare v_def text := pg_get_functiondef('public.tally_connector_state()'::regprocedure);
begin
  execute replace(v_def, 'app.is_internal()', 'app.can(''tally'')');
end $$;

-- ---------------------------------------------------------------- saving: a part you cannot see, you cannot change
-- The app's own jobs (sheet copy, mail sync) run with nobody signed in and are not affected.
create or replace function app.guard_area() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not app.can(tg_argv[0]) then raise exception 'Your login does not include this part of the app'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create or replace function app.guard_archive() returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_kind text := case when tg_op = 'DELETE' then old.kind else new.kind end;
begin
  if auth.uid() is not null and not app.can(case
       when v_kind in ('order', 'trip') then 'orders' when v_kind = 'mill_po' then 'mill' when v_kind in ('document', 'library') then 'documents' else 'money' end) then
    raise exception 'Your login does not include this part of the app';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

do $$
declare m record;
begin
  for m in select * from (values
    ('app_orders', 'orders'), ('app_order_lines', 'orders'), ('order_files', 'orders'), ('order_hand_status', 'orders'), ('order_dispatches', 'orders'),
    ('pay_entries', 'money'), ('pay_payments', 'money'), ('invoice_paperwork', 'money,tally'), ('sales_targets', 'money'), ('payment_reminders', 'money'),
    ('mill_po_uploads', 'mill,mail'), ('mill_po_lines', 'mill,mail'), ('mill_invoices', 'mill,mail'), ('vehicle_weight_log', 'mill'),
    ('count_sessions', 'stock'), ('count_lines', 'stock'), ('count_window_movements', 'stock'),
    ('gst_return_files', 'tally'), ('gst_return_lines', 'tally'), ('tally_sync_requests', 'tally'),
    ('documents', 'documents'), ('library_files', 'documents'), ('drafts', 'documents'), ('quotation_outcomes', 'mail')
  ) as t(tbl, area) loop
    execute format('drop trigger if exists guard_area on public.%I', m.tbl);
    execute format('create trigger guard_area before insert or update or delete on public.%I for each row execute function app.guard_area(%L)', m.tbl, m.area);
  end loop;
  drop trigger if exists guard_area on public.pay_hidden;
  create trigger guard_area before insert or update or delete on public.pay_hidden for each row execute function app.guard_archive();
end $$;

-- ---------------------------------------------------------------- what the sweep of a login with no parts still found
-- the archive list carries row labels: each kind goes with its part
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'pay_hidden' and cmd = 'SELECT' loop
    execute format('alter policy %I on public.pay_hidden using (app.can(case when kind in (''order'', ''trip'') then ''orders'' when kind = ''mill_po'' then ''mill,mail'' '
                   'when kind in (''document'', ''library'') then ''documents'' else ''money'' end))', p.policyname);
  end loop;
  -- the customer and vendor list: anyone with at least one part that names customers
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'parties' and cmd = 'SELECT' loop
    execute format('alter policy %I on public.parties using ((select app.can(''stock,mill,orders,money,tally,mail,market,documents'')))', p.policyname);
  end loop;
end $$;

-- three helper views of the mail job skipped the row rules (they run as their owner) and any signed-in account could read them.
-- Only the mail job uses them, and it connects as the owner.
revoke all on public.party_summary, public.thread_counterpart, public.party_owner_agg from public, anon, authenticated;

-- ---------------------------------------------------------------- the Staff and access page (owner and administrators only)
create or replace function public.team_list()
returns table (id uuid, full_name text, role text, email text, active boolean, sections text[], auth_user_id uuid, last_sign_in_at timestamptz, areas jsonb, assigned integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not app.is_admin() then raise exception 'Only the owner or an administrator can see this'; end if;
  return query
    select s.id, s.full_name, s.role::text, s.email, s.active, s.sections, s.auth_user_id, u.last_sign_in_at,
           coalesce((select jsonb_agg(jsonb_build_object('state', a.state, 'city', a.city) order by a.state, a.city nulls first) from public.market_staff_areas a where a.staff_id = s.id), '[]'::jsonb),
           (select count(*)::int from public.market_companies c where c.assigned_to = s.id)
      from public.staff s left join auth.users u on u.id = s.auth_user_id
     where s.role::text <> 'partner_rs'
     order by (s.auth_user_id is null), s.full_name;
end $$;

-- add or change a person. p: full_name, role, email, active, sections (list, or null for every part), areas [{state, city}]
create or replace function public.team_save(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := nullif(left(btrim(coalesce(p ->> 'full_name', '')), 80), '');
  v_role text := coalesce(p ->> 'role', '');
  v_email text := nullif(lower(left(btrim(coalesce(p ->> 'email', '')), 160)), '');
  v_active boolean := coalesce((p ->> 'active')::boolean, true);
  v_sections text[];
  v_old public.staff%rowtype;
  v_id uuid := p_id;
begin
  if not app.is_admin() then raise exception 'Only the owner or an administrator can change staff'; end if;
  if v_name is null then raise exception 'Type the name'; end if;
  if v_role not in ('owner', 'admin', 'approver', 'accounts', 'sales', 'office', 'viewer') then raise exception 'Choose the role'; end if;
  if jsonb_typeof(p -> 'sections') = 'array' and v_role not in ('owner', 'admin') then
    select coalesce(array_agg(x), '{}') into v_sections from jsonb_array_elements_text(p -> 'sections') x;
  end if;
  if p_id is not null then
    select * into v_old from public.staff where id = p_id for update;
    if not found or v_old.role::text = 'partner_rs' then raise exception 'No such person'; end if;
    if p_id = app.my_staff_id() and (v_role <> v_old.role::text or not v_active) then raise exception 'You cannot change your own role or switch yourself off'; end if;
    -- the user ID of someone who already has a login stays as it is
    if v_old.auth_user_id is not null then v_email := v_old.email; end if;
  end if;
  if v_email is not null and exists (select 1 from public.staff where lower(email) = v_email and id is distinct from p_id) then
    raise exception 'That email or user ID is already used by another person';
  end if;
  if p_id is null then
    insert into public.staff (full_name, role, email, active, sections) values (v_name, v_role::public.app_role, v_email, v_active, v_sections) returning id into v_id;
  else
    update public.staff set full_name = v_name, role = v_role::public.app_role, email = v_email, active = v_active, sections = v_sections where id = p_id;
  end if;
  if p ? 'areas' then
    delete from public.market_staff_areas where staff_id = v_id;
    insert into public.market_staff_areas (staff_id, state, city)
    select distinct v_id, x ->> 'state', nullif(x ->> 'city', '') from jsonb_array_elements(p -> 'areas') x
     where exists (select 1 from public.market_companies c where c.state = x ->> 'state' and (nullif(x ->> 'city', '') is null or c.city = x ->> 'city'));
  end if;
  insert into public.audit_log (actor_type, actor_staff_id, action, table_name, record_id, before_data, after_data)
  values ('staff', app.my_staff_id(), case when p_id is null then 'staff_added' else 'staff_changed' end, 'staff', v_id,
          case when p_id is not null then jsonb_build_object('role', v_old.role, 'active', v_old.active, 'sections', v_old.sections) end,
          jsonb_build_object('name', v_name, 'role', v_role, 'active', v_active, 'sections', v_sections, 'areas', p -> 'areas'));
  return v_id;
end $$;

-- join a sign-in account the app has just created to its person; p_user null records that the login was removed or its password reset
create or replace function public.team_link_login(p_staff uuid, p_user uuid, p_action text)
returns void language plpgsql security definer set search_path = public as $$
declare v public.staff%rowtype;
begin
  if not app.is_admin() then raise exception 'Only the owner or an administrator can manage logins'; end if;
  if p_action not in ('login_created', 'password_reset', 'login_removed', 'login_off', 'login_on') then raise exception 'Unknown action'; end if;
  select * into v from public.staff where id = p_staff for update;
  if not found then raise exception 'No such person'; end if;
  if p_action = 'login_created' then
    if v.auth_user_id is not null then raise exception 'This person already has a login'; end if;
    if not exists (select 1 from auth.users u where u.id = p_user and lower(u.email) = lower(v.email)) then raise exception 'The new account does not match this person'; end if;
    update public.staff set auth_user_id = p_user where id = p_staff;
  end if;
  insert into public.audit_log (actor_type, actor_staff_id, action, table_name, record_id, after_data)
  values ('staff', app.my_staff_id(), p_action, 'staff', p_staff, jsonb_build_object('name', v.full_name));
end $$;

do $$
declare f text;
begin
  foreach f in array array['team_list()', 'team_save(uuid, jsonb)', 'team_link_login(uuid, uuid, text)', 'market_log(uuid, text, date, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
