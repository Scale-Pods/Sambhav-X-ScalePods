-- Bank accounts in one place: our own (printed in payment reminders) and the suppliers' (filled into the RTGS / NEFT form).
-- An account is never overwritten: a change closes the old one and adds the new one, so it can always be seen what an account was before, who changed it and when.
create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  side text not null check (side in ('ours', 'supplier')), entity text check (entity in ('SPF', 'SAI')), party text,
  holder text not null, bank text not null, branch text not null default '', account text not null check (account ~ '^\d{9,18}$'), ifsc text not null check (ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'), account_type text not null default 'Current',
  source text not null default 'typed' check (source in ('typed', 'bill')), invoice_no text,
  created_by uuid references public.staff (id) default app.my_staff_id(), created_at timestamptz not null default now(),
  closed_at timestamptz, closed_by uuid references public.staff (id),
  check ((side = 'ours' and entity is not null and party is null) or (side = 'supplier' and entity is null and coalesce(btrim(party), '') <> '')));
create unique index bank_accounts_now on public.bank_accounts (side, coalesce(entity, app.norm_text(party))) where closed_at is null;
create index bank_accounts_party on public.bank_accounts (app.norm_text(party));
alter table public.bank_accounts enable row level security;
revoke all on public.bank_accounts from anon, authenticated;
grant select on public.bank_accounts to authenticated;
create policy internal_read on public.bank_accounts for select to authenticated using ((select app.can('money')));
create trigger bank_accounts_person after insert or update or delete on public.bank_accounts for each row execute function app.audit_person();

create function app.require_banker() returns void language plpgsql stable security definer set search_path to 'public' as $$
begin
  if coalesce(app.my_role()::text, '') not in ('owner', 'admin', 'approver', 'accounts') or not app.can('money') then raise exception 'Only the owner, an administrator, an approver or accounts can change bank details'; end if;
end $$;

-- p = {side, entity, party, holder, bank, branch, account, ifsc, type, source, invoice}. A different account number for someone who has one is refused with
-- "Please check: ..." until p_change: a changed account is the commonest way a payment is stolen.
create function public.save_bank_account(p jsonb, p_change boolean default false) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare
  v_side text := p ->> 'side'; v_entity text; v_party text; v_acc text := regexp_replace(coalesce(p ->> 'account', ''), '\s', '', 'g'); v_ifsc text := upper(regexp_replace(coalesce(p ->> 'ifsc', ''), '\s', '', 'g'));
  v_holder text := left(btrim(regexp_replace(coalesce(p ->> 'holder', ''), '\s+', ' ', 'g')), 120); v_bank text := left(btrim(coalesce(p ->> 'bank', '')), 80); v_branch text := left(btrim(coalesce(p ->> 'branch', '')), 160);
  v_type text := coalesce(nullif(left(btrim(p ->> 'type'), 30), ''), 'Current'); was public.bank_accounts; v_id uuid;
begin
  perform app.require_banker();
  if v_side = 'ours' then v_entity := p ->> 'entity'; if coalesce(v_entity, '') not in ('SPF', 'SAI') then raise exception 'Choose the company'; end if;
  elsif v_side = 'supplier' then v_party := left(btrim(regexp_replace(coalesce(p ->> 'party', ''), '\s+', ' ', 'g')), 200); if app.norm_text(v_party) = '' then raise exception 'Write the supplier''s name'; end if;
  else raise exception 'Choose whose account it is'; end if;
  if v_holder = '' then raise exception 'Write the account holder''s name'; end if;
  if v_bank = '' then raise exception 'Write the bank''s name'; end if;
  if v_acc !~ '^\d{9,18}$' then raise exception 'The account number should be 9 to 18 digits'; end if;
  if v_ifsc !~ '^[A-Z]{4}0[A-Z0-9]{6}$' then raise exception 'The IFSC should be 4 letters, a zero, then 6 letters or digits'; end if;
  perform pg_advisory_xact_lock(hashtext('bank' || v_side || coalesce(v_entity, app.norm_text(v_party))));
  select * into was from public.bank_accounts where side = v_side and closed_at is null and coalesce(entity, app.norm_text(party)) = coalesce(v_entity, app.norm_text(v_party));
  if found then
    if (was.holder, was.bank, was.branch, was.account, was.ifsc, was.account_type) = (v_holder, v_bank, v_branch, v_acc, v_ifsc, v_type) then return was.id; end if;
    if (was.account, was.ifsc) <> (v_acc, v_ifsc) and not p_change then
      raise exception 'Please check: the saved account ends in %, this one ends in %. Has % confirmed the change on a phone number you already had?', right(was.account, 4), right(v_acc, 4), coalesce(v_party, 'the bank'); end if;
    update public.bank_accounts set closed_at = now(), closed_by = app.my_staff_id() where id = was.id;
  end if;
  insert into public.bank_accounts (side, entity, party, holder, bank, branch, account, ifsc, account_type, source, invoice_no)
  values (v_side, v_entity, coalesce(was.party, v_party), v_holder, v_bank, v_branch, v_acc, v_ifsc, v_type, case when p ->> 'source' = 'bill' then 'bill' else 'typed' end, nullif(left(btrim(coalesce(p ->> 'invoice', '')), 80), ''))
  returning id into v_id;
  return v_id;
end $$;

-- take an account out of use, or put it back. The row stays.
create function public.close_bank_account(p_id uuid, p_close boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v public.bank_accounts;
begin
  perform app.require_banker();
  select * into v from public.bank_accounts where id = p_id for update;
  if not found then raise exception 'That account is not in the list'; end if;
  if p_close then update public.bank_accounts set closed_at = now(), closed_by = app.my_staff_id() where id = p_id and closed_at is null; return; end if;
  if exists (select 1 from public.bank_accounts b where b.side = v.side and b.closed_at is null and b.id <> v.id and coalesce(b.entity, app.norm_text(b.party)) = coalesce(v.entity, app.norm_text(v.party))) then raise exception 'Another account has been saved since'; end if;
  update public.bank_accounts set closed_at = null, closed_by = null where id = p_id;
end $$;
revoke all on function app.require_banker(), public.save_bank_account(jsonb, boolean), public.close_bank_account(uuid, boolean) from public, anon, authenticated;
grant execute on function public.save_bank_account(jsonb, boolean), public.close_bank_account(uuid, boolean) to authenticated;
