-- Our own details on the HDFC RTGS / NEFT form (name as on the account, account number, mobile, phone, e-mail, address), one set per company,
-- kept in settings so everyone preparing a form uses the same. Staff can read settings already; saving goes through this function.

create or replace function public.save_rtgs_remitter(p_entity text, p_details jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v jsonb;
begin
  if coalesce(app.my_role()::text, '') not in ('owner', 'admin', 'approver', 'accounts') then
    raise exception 'Only the owner, an administrator, an approver or accounts can change the company bank details';
  end if;
  if p_entity not in ('SPF', 'SAI') then raise exception 'Unknown company'; end if;
  v := jsonb_build_object(
    'name',    left(btrim(coalesce(p_details->>'name', '')), 120),
    'account', left(regexp_replace(coalesce(p_details->>'account', ''), '\D', '', 'g'), 30),
    'mobile',  left(btrim(coalesce(p_details->>'mobile', '')), 30),
    'tel',     left(btrim(coalesce(p_details->>'tel', '')), 40),
    'email',   left(btrim(coalesce(p_details->>'email', '')), 120),
    'address', left(btrim(coalesce(p_details->>'address', '')), 240));
  if (v->>'account') <> '' and (v->>'account') !~ '^\d{9,18}$' then raise exception 'The account number should be 9 to 18 digits'; end if;
  insert into public.settings (key, value, description, status, updated_by, updated_at)
  values ('rtgs_remitter_' || p_entity, v, 'Our details on the HDFC RTGS / NEFT form for ' || p_entity, 'approved', (select id from public.staff where auth_user_id = auth.uid() limit 1), now())
  on conflict (key) do update set value = excluded.value, status = 'approved', updated_by = excluded.updated_by, updated_at = now();
end $$;

revoke all on function public.save_rtgs_remitter(text, jsonb) from public, anon;
grant execute on function public.save_rtgs_remitter(text, jsonb) to authenticated;
