-- The market list: companies that buy steel plate (from the prospect file Harshil shared), who is chasing each one, and what came of it.
-- It is kept apart from parties / Tally: these are mostly not our customers yet. A company is matched to Tally by GSTIN when a page is opened.
-- Access is narrower than the rest of the app, as the source file had it: the owner and administrators see everything; anyone else sees only
-- the companies assigned to them. Which competitors supply a company, and the export buyers, are for the owner and administrators only,
-- so they sit in their own tables.

create table if not exists public.market_companies (
  id              uuid primary key default gen_random_uuid(),
  gstin           text not null unique check (gstin ~ '^[0-9A-Z]{15}$'),
  name            text not null,
  segment         text not null check (segment in ('end_user', 'trader', 'unclassified')),
  tier            text not null check (tier in ('A', 'B', 'C', 'D')),
  score           integer not null default 0,
  value_inr       numeric(16, 2) not null default 0,
  txns            integer not null default 0,
  materials       text[] not null default '{}',
  material_groups text[] not null default '{}',
  relevance       text not null default 'U' check (relevance in ('H', 'M', 'L', 'U')),
  state_code      text not null,
  state           text not null,
  city            text,
  areas           text[] not null default '{}',
  pins            text[] not null default '{}',
  address         text,
  territory       text[] not null default '{}',
  assigned_to     uuid references public.staff (id) on delete set null,
  assigned_by     uuid references public.staff (id) on delete set null,
  assigned_at     timestamptz,
  status          text not null default 'not_contacted'
                  check (status in ('not_contacted', 'called', 'meeting_fixed', 'quotation_sent', 'negotiating', 'converted', 'not_interested')),
  next_date       date,
  updated_at      timestamptz not null default now()
);
create index if not exists market_companies_assigned on public.market_companies (assigned_to);
create index if not exists market_companies_state on public.market_companies (state, tier);
create index if not exists market_companies_pins on public.market_companies using gin (pins);
create index if not exists market_companies_value on public.market_companies (value_inr desc);

create table if not exists public.market_suppliers (
  company_id uuid not null references public.market_companies (id) on delete cascade,
  supplier   text not null,
  primary key (company_id, supplier)
);
create index if not exists market_suppliers_supplier on public.market_suppliers (supplier);

create table if not exists public.market_notes (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.market_companies (id) on delete cascade,
  staff_id   uuid references public.staff (id) on delete set null,
  status     text not null,
  next_date  date,
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists market_notes_company on public.market_notes (company_id, created_at desc);
create index if not exists market_notes_staff on public.market_notes (staff_id, created_at desc);

create table if not exists public.market_export_buyers (
  code      text primary key,
  name      text not null,
  country   text,
  value_inr numeric(16, 2) not null default 0,
  shipments integer not null default 0,
  materials text[] not null default '{}',
  suppliers text[] not null default '{}'
);

alter table public.market_companies     enable row level security;
alter table public.market_suppliers     enable row level security;
alter table public.market_notes         enable row level security;
alter table public.market_export_buyers enable row level security;

revoke all on public.market_companies, public.market_suppliers, public.market_notes, public.market_export_buyers from anon, authenticated;
grant select on public.market_companies, public.market_suppliers, public.market_notes, public.market_export_buyers to authenticated;

create policy market_read on public.market_companies for select to authenticated
  using ((select app.is_admin()) or ((select app.is_internal()) and assigned_to = (select app.my_staff_id())));
create policy market_admin_read on public.market_suppliers for select to authenticated using ((select app.is_admin()));
create policy market_admin_read on public.market_export_buyers for select to authenticated using ((select app.is_admin()));
-- the history of a company goes with the company: whoever may see it may see its notes
create policy market_read on public.market_notes for select to authenticated
  using ((select app.is_admin()) or exists (select 1 from public.market_companies c where c.id = company_id));

-- give companies to a person (or take them back with a null person)
create or replace function public.market_assign(p_ids uuid[], p_staff uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
  v_name text;
begin
  if not app.is_admin() then raise exception 'Only the owner or an administrator can assign companies'; end if;
  if coalesce(array_length(p_ids, 1), 0) not between 1 and 5000 then raise exception 'Choose the companies to assign'; end if;
  if p_staff is not null then
    select full_name into v_name from public.staff where id = p_staff and active and role::text <> 'partner_rs';
    if not found then raise exception 'Choose who to assign to'; end if;
  end if;
  update public.market_companies
     set assigned_to = p_staff, assigned_by = app.my_staff_id(), assigned_at = now(), updated_at = now()
   where id = any (p_ids) and assigned_to is distinct from p_staff;
  get diagnostics v_n = row_count;
  insert into public.audit_log (actor_type, actor_staff_id, action, table_name, after_data)
  values ('staff', app.my_staff_id(), 'market_assigned', 'market_companies',
          jsonb_build_object('to', v_name, 'companies', v_n, 'ids', case when array_length(p_ids, 1) <= 100 then to_jsonb(p_ids) end));
  return v_n;
end $$;

-- record a call or visit: the company takes the new status and date, and the line stays in its history
create or replace function public.market_log(p_company uuid, p_status text, p_next date, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_to uuid;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 1000), '');
begin
  select assigned_to into v_to from public.market_companies where id = p_company for update;
  if not found then raise exception 'No such company'; end if;
  -- coalesce: a company assigned to nobody must not slip through as "unknown"
  if not (app.is_admin() or coalesce(app.is_internal() and app.my_role()::text <> 'viewer' and v_to = app.my_staff_id(), false)) then
    raise exception 'This company is not assigned to you';
  end if;
  if p_status not in ('not_contacted', 'called', 'meeting_fixed', 'quotation_sent', 'negotiating', 'converted', 'not_interested') then
    raise exception 'Choose a status';
  end if;
  update public.market_companies set status = p_status, next_date = p_next, updated_at = now() where id = p_company;
  insert into public.market_notes (company_id, staff_id, status, next_date, note) values (p_company, app.my_staff_id(), p_status, p_next, v_note);
end $$;

revoke all on function public.market_assign(uuid[], uuid) from public, anon;
revoke all on function public.market_log(uuid, text, date, text) from public, anon;
grant execute on function public.market_assign(uuid[], uuid) to authenticated;
grant execute on function public.market_log(uuid, text, date, text) to authenticated;
