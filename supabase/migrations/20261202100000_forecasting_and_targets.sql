-- Forecasting, Digital Brain 12-Parameters, Targets, Scorecards, and Alert Triggers
-- Migration: 20261202100000_forecasting_and_targets.sql

-- 1. Salesperson & Company Quarterly Targets (Conservative / Aggressive + New Customers + Debtor Days)
create table if not exists public.sales_targets (
  id uuid primary key default gen_random_uuid(),
  fy_quarter text not null, -- e.g. 'FY26-27 Q4', 'FY27-28 Q1'
  company text not null check (company in ('SPF', 'SAI')),
  salesperson text not null,
  conservative_inr numeric(16, 2) not null default 0,
  aggressive_inr numeric(16, 2) not null default 0,
  new_customers_target integer not null default 0,
  debtor_days_target integer not null default 45,
  updated_by text,
  updated_at timestamptz not null default now(),
  unique (fy_quarter, company, salesperson)
);

-- Seed key persons from client specification (SPF: 6, SAI: 3)
insert into public.sales_targets (fy_quarter, company, salesperson, conservative_inr, aggressive_inr, new_customers_target, debtor_days_target)
values
  ('FY26-27 Q4', 'SPF', 'Harshil', 0, 0, 3, 45),
  ('FY26-27 Q4', 'SPF', 'Sagar', 0, 0, 4, 45),
  ('FY26-27 Q4', 'SPF', 'Mukesh', 0, 0, 3, 45),
  ('FY26-27 Q4', 'SPF', 'Ronik', 0, 0, 4, 45),
  ('FY26-27 Q4', 'SPF', 'Aishwariya', 0, 0, 4, 45),
  ('FY26-27 Q4', 'SPF', 'Siddh', 0, 0, 3, 45),
  ('FY26-27 Q4', 'SAI', 'Ronak', 0, 0, 3, 45),
  ('FY26-27 Q4', 'SAI', 'Harshil', 0, 0, 2, 45),
  ('FY26-27 Q4', 'SAI', 'Mukesh', 0, 0, 2, 45),
  ('FY27-28 Q1', 'SPF', 'Harshil', 0, 0, 3, 42),
  ('FY27-28 Q1', 'SPF', 'Sagar', 0, 0, 4, 42),
  ('FY27-28 Q1', 'SPF', 'Mukesh', 0, 0, 3, 42),
  ('FY27-28 Q1', 'SPF', 'Ronik', 0, 0, 4, 42),
  ('FY27-28 Q1', 'SPF', 'Aishwariya', 0, 0, 4, 42),
  ('FY27-28 Q1', 'SPF', 'Siddh', 0, 0, 3, 42),
  ('FY27-28 Q1', 'SAI', 'Ronak', 0, 0, 3, 42),
  ('FY27-28 Q1', 'SAI', 'Harshil', 0, 0, 2, 42),
  ('FY27-28 Q1', 'SAI', 'Mukesh', 0, 0, 2, 42)
on conflict (fy_quarter, company, salesperson) do nothing;

-- 2. Stock Forecasting Parameters (Lead time, RYG thresholds, carrying cost)
create table if not exists public.stock_forecast_rules (
  id uuid primary key default gen_random_uuid(),
  grade_code text not null unique,
  lead_time_days integer not null default 35,
  red_months numeric(5, 2) not null default 1.0,
  yellow_months numeric(5, 2) not null default 2.0,
  excess_months numeric(5, 2) not null default 6.0,
  safety_stock_days integer not null default 15,
  monthly_interest_pct numeric(5, 2) not null default 1.5,
  updated_at timestamptz not null default now()
);

-- 3. Alert, Reminder & Notification Trigger Rules + Prompt Templates
create table if not exists public.alert_trigger_rules (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  category text not null check (category in ('stock', 'po_timing', 'receivables', 'quotations', 'delivery', 'sales_target')),
  condition_summary text not null,
  threshold_value numeric(14, 2),
  threshold_unit text,
  cooldown_hours integer not null default 24,
  channels text[] not null default array['dashboard', 'email']::text[],
  prompt_template text not null,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.alert_trigger_rules (code, title, category, condition_summary, threshold_value, threshold_unit, cooldown_hours, channels, prompt_template)
values
  ('RED_STOCK_REORDER', 'Red Stock: Under 1 Month Cover', 'stock', 'Months of cover < 1.0 after adding incoming mill orders and subtracting committed orders', 1.0, 'months', 24, array['dashboard', 'email', 'whatsapp'], 'Stock for {{grade}} {{thickness_mm}}mm is in RED zone ({{months_of_cover}} months cover, {{stock_kg}} kg). Lead time is {{lead_time_days}} days. Draft an urgent mill PO recommendation for {{recommended_kg}} kg.'),
  ('PO_TIMING_DUE', 'Purchase Order Timing Window Reached', 'po_timing', 'Days of stock <= lead_time_days + safety_stock_days and no sufficient pending mill order', 50, 'days', 24, array['dashboard', 'email'], 'Days of stock for {{grade}} {{thickness_mm}}mm is {{days_of_stock}} days (lead time {{lead_time_days}}d + safety {{safety_days}}d). Trigger purchase order by {{order_by_date}}.'),
  ('EXCESS_DEAD_STOCK', 'Excess / Dead Stock Interest Alert', 'stock', 'Stock held > 6 months or cover > 6 months accruing 1.5% monthly interest', 6.0, 'months', 168, array['dashboard', 'email'], '{{grade}} {{thickness_mm}}mm has {{months_of_cover}} months cover ({{stock_kg}} kg, INR {{stock_value_inr}}), accruing INR {{monthly_interest_inr}}/mo interest at 1.5%. Suggest Dream 11 accounts to pitch this material.'),
  ('DEBTOR_SLOWING_PAYER', 'Overdue Debtor / Slowing Payer Reminder', 'receivables', 'Invoice > 60/90 days overdue or 3-month average days to pay increased by >= 10 days', 60, 'days', 72, array['dashboard', 'email', 'whatsapp'], 'Write a polite but firm payment reminder for {{customer_name}} ({{company}}) for overdue INR {{overdue_inr}} (avg days to pay: {{avg_pay_days}}d, target: {{target_days}}d).'),
  ('QUOTE_FOLLOWUP_DUE', 'Quotation Follow-Up & Outcome Check', 'quotations', 'Open quotation older than 3 days with no recorded outcome (won/lost/pending)', 3, 'days', 48, array['dashboard', 'email'], 'Follow up with {{customer_name}} on quotation {{quote_ref}} for {{grade}} (INR {{quote_value_inr}}) sent {{days_ago}} days ago. Ask for status or record won/lost reason.'),
  ('ORDER_PAST_DELIVERY', 'Open Order Past Delivery Date', 'delivery', 'Customer order status is open and promised delivery_date < today', 0, 'days', 24, array['dashboard', 'whatsapp'], 'Order {{order_no}} for {{customer_name}} ({{salesperson}}) is {{days_late}} days past delivery date. Summarize blocker and dispatch ETA.')
on conflict (code) do nothing;

-- 4. Quotation Outcomes (Parameter 2 & Section 5 #1: won / lost / reason)
create table if not exists public.quotation_outcomes (
  id uuid primary key default gen_random_uuid(),
  quotation_ref text not null unique,
  customer_name text,
  salesperson text,
  company text check (company in ('SPF', 'SAI')),
  amount_inr numeric(16, 2),
  outcome text not null check (outcome in ('open', 'won', 'lost', 'cancelled')) default 'open',
  loss_reason text,
  recorded_by text,
  recorded_at timestamptz not null default now()
);

-- 5. Grade Canonical Aliases (Section 5 #5: e.g. SA 387 Gr 11 Cl2 spelled three ways)
create table if not exists public.grade_aliases (
  id uuid primary key default gen_random_uuid(),
  raw_name text not null unique,
  canonical_grade text not null,
  created_at timestamptz not null default now()
);

-- RLS Policies (read for authenticated staff, write for authenticated)
alter table public.sales_targets enable row level security;
alter table public.stock_forecast_rules enable row level security;
alter table public.alert_trigger_rules enable row level security;
alter table public.quotation_outcomes enable row level security;
alter table public.grade_aliases enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'sales_targets' and policyname = 'staff_read_sales_targets') then
    create policy staff_read_sales_targets on public.sales_targets for select to authenticated using (true);
    create policy staff_write_sales_targets on public.sales_targets for all to authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'stock_forecast_rules' and policyname = 'staff_read_stock_forecast_rules') then
    create policy staff_read_stock_forecast_rules on public.stock_forecast_rules for select to authenticated using (true);
    create policy staff_write_stock_forecast_rules on public.stock_forecast_rules for all to authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'alert_trigger_rules' and policyname = 'staff_read_alert_trigger_rules') then
    create policy staff_read_alert_trigger_rules on public.alert_trigger_rules for select to authenticated using (true);
    create policy staff_write_alert_trigger_rules on public.alert_trigger_rules for all to authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'quotation_outcomes' and policyname = 'staff_read_quotation_outcomes') then
    create policy staff_read_quotation_outcomes on public.quotation_outcomes for select to authenticated using (true);
    create policy staff_write_quotation_outcomes on public.quotation_outcomes for all to authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where tablename = 'grade_aliases' and policyname = 'staff_read_grade_aliases') then
    create policy staff_read_grade_aliases on public.grade_aliases for select to authenticated using (true);
    create policy staff_write_grade_aliases on public.grade_aliases for all to authenticated using (true) with check (true);
  end if;
end $$;
