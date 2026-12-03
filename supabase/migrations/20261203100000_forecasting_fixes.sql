-- Fixes to 20261202100000_forecasting_and_targets.sql.
-- 1. That file's rules let every signed-in account (including the outside partner role) read the new tables, and added the same open rules to two tables
--    that already existed (grade_aliases, quotation_outcomes) and had rules of their own. Reading is now for staff logins only, like the rest of the app.
-- 2. Nobody could save a target or an alert rule (signed-in users have read permission only). Saving now goes through two functions that check the role.

drop policy if exists staff_read_grade_aliases        on public.grade_aliases;
drop policy if exists staff_write_grade_aliases       on public.grade_aliases;
drop policy if exists staff_read_quotation_outcomes   on public.quotation_outcomes;
drop policy if exists staff_write_quotation_outcomes  on public.quotation_outcomes;

drop policy if exists staff_read_sales_targets        on public.sales_targets;
drop policy if exists staff_write_sales_targets       on public.sales_targets;
drop policy if exists staff_read_stock_forecast_rules on public.stock_forecast_rules;
drop policy if exists staff_write_stock_forecast_rules on public.stock_forecast_rules;
drop policy if exists staff_read_alert_trigger_rules  on public.alert_trigger_rules;
drop policy if exists staff_write_alert_trigger_rules on public.alert_trigger_rules;

drop policy if exists internal_read on public.sales_targets;
drop policy if exists internal_read on public.stock_forecast_rules;
drop policy if exists internal_read on public.alert_trigger_rules;
create policy internal_read on public.sales_targets        for select to authenticated using ((select app.is_internal()));
create policy internal_read on public.stock_forecast_rules for select to authenticated using ((select app.is_internal()));
create policy internal_read on public.alert_trigger_rules  for select to authenticated using ((select app.is_internal()));

create or replace function public.save_sales_target(p_quarter text, p_company text, p_person text, p_conservative numeric, p_aggressive numeric, p_new_customers integer, p_debtor_days integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_admin() then raise exception 'Only the owner or an administrator can change targets'; end if;
  if p_quarter !~ '^FY\d{2}-\d{2} Q[1-4]$' then raise exception 'The quarter is not written correctly'; end if;
  if p_company not in ('SPF', 'SAI') or coalesce(btrim(p_person), '') = '' then raise exception 'Company and salesperson are needed'; end if;
  if least(p_conservative, p_aggressive, p_new_customers, p_debtor_days) < 0 then raise exception 'Targets cannot be negative'; end if;
  insert into public.sales_targets (fy_quarter, company, salesperson, conservative_inr, aggressive_inr, new_customers_target, debtor_days_target, updated_by, updated_at)
  values (p_quarter, p_company, btrim(p_person), p_conservative, p_aggressive, p_new_customers, p_debtor_days,
          (select full_name from public.staff where auth_user_id = auth.uid() limit 1), now())
  on conflict (fy_quarter, company, salesperson) do update set
    conservative_inr = excluded.conservative_inr, aggressive_inr = excluded.aggressive_inr, new_customers_target = excluded.new_customers_target,
    debtor_days_target = excluded.debtor_days_target, updated_by = excluded.updated_by, updated_at = now();
end $$;

create or replace function public.save_alert_rule(p_code text, p_enabled boolean, p_prompt text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_admin() then raise exception 'Only the owner or an administrator can change alert rules'; end if;
  update public.alert_trigger_rules
     set enabled = coalesce(p_enabled, enabled), prompt_template = coalesce(nullif(btrim(p_prompt), ''), prompt_template), updated_at = now()
   where code = p_code;
  if not found then raise exception 'That alert rule does not exist'; end if;
end $$;

revoke all on function public.save_sales_target(text, text, text, numeric, numeric, integer, integer) from public, anon;
revoke all on function public.save_alert_rule(text, boolean, text) from public, anon;
grant execute on function public.save_sales_target(text, text, text, numeric, numeric, integer, integer) to authenticated;
grant execute on function public.save_alert_rule(text, boolean, text) to authenticated;
