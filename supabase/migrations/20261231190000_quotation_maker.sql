-- The quotation maker: quotations written in the app, in the house format, from the mail they answer. The tables were made in October for this and are still empty.
-- The number is never made up here: a person types the number that was reserved for the enquiry. A revision keeps its number and adds R, R1, R2 (decided by HJ, Round 6).

alter table public.quotations
  add column fy text not null default '',                 -- the financial year the number belongs to: 2026-27
  add column stage text not null default 'draft' check (stage in ('draft', 'in_mail', 'sent')),
  add column party_name text, add column address text, add column attn text, add column email text, add column phone text,
  add column enquiry_date date, add column client_ref text, add column show_total boolean not null default true, add column terms jsonb not null default '[]',
  add column revision_of uuid references public.quotations (id), add column revision_reason text check (revision_reason in ('discount', 'specification', 'quantity', 'other')),
  add column mailbox_id uuid references public.mailboxes (id), add column gmail_thread_id text, add column enquiry_subject text, add column gmail_message_id text,
  add column prefill text not null default 'none' check (prefill in ('table', 'ai', 'none')), -- how the items came in, so we can see how often reading the enquiry works
  add column created_by uuid references public.staff (id) default app.my_staff_id(), add column updated_by uuid references public.staff (id), add column updated_at timestamptz, add column sent_at timestamptz, add column sent_by uuid references public.staff (id);
alter table public.quotations drop constraint quotations_entity_id_quote_no_key;
create unique index quotations_number on public.quotations (entity_id, fy, quote_no) where status <> 'withdrawn'; -- a number set aside by mistake can be used again
create index quotations_thread on public.quotations (gmail_thread_id) where gmail_thread_id is not null;
create index quotations_revision_of on public.quotations (revision_of) where revision_of is not null;

alter table public.quotation_lines
  add column kind text not null default 'item' check (kind in ('item', 'head')), add column heading text, add column description text not null default '',
  add column unit text, add column per_unit text, add column regret boolean not null default false,
  add column was_rate numeric(14, 3); -- the rate before a revision, as a number: what was given away can be counted
create index quotation_lines_heading on public.quotation_lines (app.norm_text(heading)) where kind = 'item' and rate is not null;

-- the letterhead, footer and stamp of each company: kept here and not in the code, which is public. Only the server reads them.
create table public.quotation_pictures (
  company text not null check (company in ('SPF', 'SAI')), kind text not null check (kind in ('header', 'footer', 'stamp')), bytes bytea not null, updated_at timestamptz not null default now(), primary key (company, kind));
alter table public.quotation_pictures enable row level security;
revoke all on public.quotation_pictures from anon, authenticated;

create trigger quotations_person after insert or update or delete on public.quotations for each row execute function app.audit_person();

create function app.require_quoter() returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  perform app.require_adder();
  if not app.can('mail') then raise exception 'Your login does not include Mail and leads'; end if;
end $$;

-- ---- save (new when p_id is null). p is the quotation as the screen holds it; everything is checked again.
create function public.save_quotation(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare
  v public.quotations; v_id uuid := p_id; x jsonb; n int := 0; v_head text; v_rate numeric; v_qty numeric; v_total numeric := 0; v_whole boolean := true;
  v_no text := upper(regexp_replace(coalesce(p ->> 'no', ''), '\s+', '', 'g')); v_date date := app.form_date(p ->> 'date'); v_fy text; v_entity uuid; v_was record; v_of uuid; v_units text[] := array['KG','TON','NOS','MTR','SQM','SET','FEET','LOT'];
  v_party text := nullif(left(btrim(regexp_replace(coalesce(p ->> 'party', ''), '\s+', ' ', 'g')), 120), '');
begin
  perform app.require_quoter();
  if v_no !~ '^\d{1,5}(R\d{0,2})?$' then raise exception 'The quotation number should look like 1884, 1884R or 1884R1'; end if;
  if v_party is null then raise exception 'Write the customer''s name'; end if;
  if coalesce(p ->> 'company', '') not in ('SPF', 'SAI') then raise exception 'Choose the company'; end if;
  select id into strict v_entity from public.entities where name = case p ->> 'company' when 'SAI' then 'Sai Steel & Engineering' else 'Sambhav Pipes & Fittings' end;
  v_fy := (extract(year from v_date - interval '3 months'))::int || '-' || lpad(((extract(year from v_date - interval '3 months')::int + 1) % 100)::text, 2, '0');
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') not between 1 and 150 then raise exception 'Enter between 1 and 150 items'; end if;
  if jsonb_typeof(p -> 'terms') is distinct from 'array' or jsonb_array_length(p -> 'terms') > 16 or length(p ->> 'terms') > 8000 then raise exception 'There are too many terms'; end if;

  if v_id is not null then
    select * into v from public.quotations where id = v_id for update;
    if not found then raise exception 'That quotation does not exist'; end if;
    if v.stage = 'sent' then raise exception 'Quotation % has been sent, so it stays as it is. Make a revision instead', v.quote_no; end if;
    if v.status = 'withdrawn' then raise exception 'Quotation % was set aside. Bring it back first', v.quote_no; end if;
  end if;
  select q.id, s.full_name into v_was from public.quotations q left join public.staff s on s.id = q.created_by
   where q.entity_id = v_entity and q.fy = v_fy and q.quote_no = v_no and q.status <> 'withdrawn' and q.id is distinct from v_id;
  if found then raise exception 'Quotation % is already in the app%', v_no, coalesce(', made by ' || v_was.full_name, ''); end if;
  v_of := nullif(p ->> 'revisionOf', '')::uuid;
  if v_of is not null and not exists (select 1 from public.quotations where id = v_of and entity_id = v_entity and regexp_replace(quote_no, 'R\d*$', '') = regexp_replace(v_no, 'R\d*$', '')) then
    raise exception 'A revision keeps the number of the quotation it changes'; end if;

  if v_id is null then
    insert into public.quotations (entity_id, quote_no, quote_date, fy, party_name, source, revision_of, revision_reason, mailbox_id, gmail_thread_id, enquiry_subject, prefill, salesperson_id)
    values (v_entity, v_no, v_date, v_fy, v_party, 'dashboard', v_of, nullif(p ->> 'reason', ''), (select id from public.mailboxes where id::text = p ->> 'mailbox'), nullif(left(p ->> 'thread', 60), ''), nullif(left(p ->> 'subject', 300), ''),
            case when p ->> 'prefill' in ('table', 'ai') then p ->> 'prefill' else 'none' end, app.my_staff_id())
    returning id into v_id;
  end if;

  delete from public.quotation_lines where quotation_id = v_id;
  for x in select * from jsonb_array_elements(p -> 'lines') loop
    n := n + 1;
    if x ->> 'kind' = 'head' then
      v_head := left(btrim(x ->> 'text'), 300);
      insert into public.quotation_lines (quotation_id, line_no, kind, description) values (v_id, n, 'head', v_head);
      continue;
    end if;
    if not (coalesce(x ->> 'unit', '') = any (v_units)) or not (coalesce(x ->> 'per', '') = any (v_units)) then raise exception 'Line %: choose the unit', n; end if;
    v_qty := app.form_num(x ->> 'qty', 'Line ' || n || ': the quantity'); v_rate := case when coalesce((x ->> 'regret')::boolean, false) then null else app.form_num(x ->> 'rate', 'Line ' || n || ': the rate') end;
    insert into public.quotation_lines (quotation_id, line_no, kind, heading, description, grade_raw, size_text, quantity, unit, rate, rate_unit, per_unit, regret, was_rate)
    values (v_id, n, 'item', v_head, left(btrim(coalesce(x ->> 'text', '')), 300), v_head, left(btrim(coalesce(x ->> 'text', '')), 300), v_qty, x ->> 'unit', v_rate, x ->> 'per', x ->> 'per', coalesce((x ->> 'regret')::boolean, false),
            app.form_num(x ->> 'was', 'Line ' || n || ': the earlier rate'));
    if not coalesce((x ->> 'regret')::boolean, false) then
      if v_qty is null or v_rate is null or x ->> 'unit' <> x ->> 'per' then v_whole := false; else v_total := v_total + round(v_qty * v_rate, 2); end if;
    end if;
  end loop;

  update public.quotations set entity_id = v_entity, quote_no = v_no, quote_date = v_date, fy = v_fy, party_name = v_party, address = nullif(left(p ->> 'address', 400), ''), attn = nullif(left(p ->> 'attn', 80), ''),
    email = nullif(left(p ->> 'email', 160), ''), phone = nullif(left(p ->> 'phone', 60), ''), enquiry_date = case when p ->> 'enquiryDate' ~ '^\d{4}-\d{2}-\d{2}$' then (p ->> 'enquiryDate')::date end, client_ref = nullif(left(p ->> 'clientRef', 120), ''),
    show_total = coalesce((p ->> 'showTotal')::boolean, true), terms = p -> 'terms', total_value = case when v_whole and v_total > 0 then v_total end,
    payment_terms = (select t ->> 'value' from jsonb_array_elements(p -> 'terms') t where t ->> 'label' ilike 'payment%' limit 1), delivery_terms = (select t ->> 'value' from jsonb_array_elements(p -> 'terms') t where t ->> 'label' ilike 'deliver%' limit 1),
    revision_reason = coalesce(nullif(p ->> 'reason', ''), revision_reason), updated_by = app.my_staff_id(), updated_at = now()
   where id = v_id;
  return v_id;
end $$;

-- ---- what became of it. Two clicks: the result, and for a lost one the reason.
create function public.set_quotation_result(p_id uuid, p_result text, p_reason text default null) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v public.quotations;
begin
  perform app.require_quoter();
  select * into v from public.quotations where id = p_id for update;
  if not found then raise exception 'That quotation does not exist'; end if;
  if v.stage = 'draft' or v.status = 'withdrawn' then raise exception 'Quotation % has not gone to the customer yet', v.quote_no; end if;
  if p_result not in ('quoted', 'won', 'lost', 'no_reply') then raise exception 'Choose won, lost or no reply'; end if;
  if p_result = 'lost' and coalesce(p_reason, '') not in ('Price', 'Delivery', 'Make not approved', 'MTC or marking', 'Credit terms', 'No reason given') then raise exception 'Choose why it was lost'; end if;
  update public.quotations set status = p_result::public.quote_status, updated_by = app.my_staff_id(), updated_at = now() where id = p_id;
  delete from public.quotation_outcomes where quotation_id = p_id; -- one result each (the forecast counts them); the history keeps what was said before
  if p_result <> 'quoted' then
    insert into public.quotation_outcomes (quotation_id, outcome, lost_reason, recorded_by) values (p_id, p_result::public.quote_status, case when p_result = 'lost' then p_reason end, app.my_staff_id());
  end if;
end $$;

-- ---- set a draft aside, and bring it back. Nothing is deleted; a quotation that was sent cannot be set aside.
create function public.set_quotation_aside(p_id uuid, p_aside boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v public.quotations;
begin
  perform app.require_quoter();
  select * into v from public.quotations where id = p_id for update;
  if not found then raise exception 'That quotation does not exist'; end if;
  if v.stage = 'sent' then raise exception 'Quotation % has been sent, so it stays in the list', v.quote_no; end if;
  if not p_aside and exists (select 1 from public.quotations q where q.entity_id = v.entity_id and q.fy = v.fy and q.quote_no = v.quote_no and q.status <> 'withdrawn' and q.id <> v.id) then
    raise exception 'Number % has been used by another quotation since', v.quote_no; end if;
  update public.quotations set status = case when p_aside then 'withdrawn' else 'quoted' end::public.quote_status, updated_by = app.my_staff_id(), updated_at = now() where id = p_id;
end $$;

revoke all on function app.require_quoter(), public.save_quotation(uuid, jsonb), public.set_quotation_result(uuid, text, text), public.set_quotation_aside(uuid, boolean) from public, anon;
grant execute on function public.save_quotation(uuid, jsonb), public.set_quotation_result(uuid, text, text), public.set_quotation_aside(uuid, boolean) to authenticated;
revoke all on function app.require_quoter() from authenticated;

-- the "gone quiet" list looks at sent quotations only
create or replace view public.v_dead_leads with (security_invoker = true) as
select q.id as quotation_id, q.entity_id, q.party_id, q.quote_no, q.quote_date, q.salesperson_id
  from public.quotations q
 where q.status = 'quoted' and q.stage = 'sent' and q.quote_date <= current_date - coalesce((select (value #>> '{}')::integer from public.settings where key = 'dead_lead_after_days'), 30)
   and not exists (select 1 from public.orders o where o.customer_party_id = q.party_id and o.po_date >= q.quote_date);
