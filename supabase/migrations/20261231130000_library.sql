-- The dumping ground (document library): two stores, one for mill test certificates and one for any other file (24 Dec meeting).
-- Separate from Documents: nothing here waits for review or makes a draft. The AI reads each file so that the Digital Brain can find it
-- and hand it back. Files are archived, not deleted (the same archive as everywhere else).

insert into storage.buckets (id, name, public, file_size_limit) values ('library', 'library', false, 26214400) on conflict (id) do nothing;
drop policy if exists library_files_insert on storage.objects;
create policy library_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'library' and name ~ '^[0-9]{4}-[0-9]{2}/[0-9a-f-]{36}-[A-Za-z0-9._-]{0,80}$' and (select app.can_read_documents()));
drop policy if exists library_files_read on storage.objects;
create policy library_files_read on storage.objects for select to authenticated using (bucket_id = 'library' and (select app.can_read_documents()));
drop policy if exists library_files_delete on storage.objects;
create policy library_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'library' and owner_id = (select auth.uid())::text and created_at > now() - interval '1 hour' and (select app.can_read_documents()));

create table if not exists public.library_files (
  id           uuid primary key default gen_random_uuid(),
  store        text not null check (store in ('mtc', 'other')),
  file_name    text not null,
  mime_type    text not null,
  size_bytes   bigint not null,
  sha256       text not null,
  storage_path text not null,
  read_status  text not null default 'waiting' check (read_status in ('waiting', 'read', 'failed')),
  read_error   text,
  title        text,
  summary      text,
  details      jsonb not null default '{}',   -- what the AI read, field by field
  checks       jsonb not null default '[]',   -- what the rules in code doubt about a certificate
  search_text  text not null default '',      -- name, what was read and the file's own text: what a search looks through
  uploaded_by  uuid references public.staff (id),
  uploaded_at  timestamptz not null default now(),
  read_at      timestamptz
);
create index if not exists library_files_store on public.library_files (store, uploaded_at desc);
create unique index if not exists library_files_once on public.library_files (store, sha256);

create table if not exists public.library_reads (
  id            uuid primary key default gen_random_uuid(),
  file_id       uuid not null references public.library_files (id) on delete cascade,
  model         text not null,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  usd           numeric(10, 5) not null default 0,
  created_by    uuid references public.staff (id),
  created_at    timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['library_files', 'library_reads'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists docs_read on public.%I', t);
    execute format('create policy docs_read on public.%I for select to authenticated using ((select app.can_read_documents()))', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- the archive covers stored files too
alter table public.pay_hidden drop constraint if exists pay_hidden_kind_check;
alter table public.pay_hidden add constraint pay_hidden_kind_check
  check (kind in ('sales', 'purchase', 'expense', 'gpay', 'petty', 'brokerage', 'receivable', 'payable', 'order', 'trip', 'mill_po', 'document', 'library'));

create or replace view public.v_library with (security_invoker = true) as
  select f.* from public.library_files f
   where not exists (select 1 from public.pay_hidden h where h.kind = 'library' and h.row_key = f.id::text);
revoke all on public.v_library from public, anon, authenticated;
grant select on public.v_library to authenticated;

create or replace function public.archive_rows(p_kind text, p_rows jsonb, p_batch uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_batch uuid := coalesce(p_batch, gen_random_uuid());
  r record;
  v_done integer := 0;
  v_skipped integer := 0;
begin
  perform app.require_remover();
  if p_kind is null or p_kind not in ('sales', 'purchase', 'expense', 'gpay', 'petty', 'brokerage', 'receivable', 'payable', 'order', 'trip', 'mill_po', 'document', 'library') then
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

-- ---------------------------------------------------------------- add and read
-- The same file in the same store is kept once; adding it again brings it back if it had been archived.
create or replace function public.add_library_file(p_store text, p_name text, p_mime text, p_size bigint, p_sha256 text, p_path text)
returns table (id uuid, already boolean)
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform app.require_adder();
  if p_store is null or p_store not in ('mtc', 'other') then raise exception 'Choose the store'; end if;
  if coalesce(btrim(p_name), '') = '' or coalesce(p_sha256, '') = '' then raise exception 'The file details are incomplete'; end if;
  if p_size is null or p_size < 1 or p_size > 26214400 then raise exception 'The file must be between 1 byte and 25 MB'; end if;
  if p_path !~ '^[0-9]{4}-[0-9]{2}/[0-9a-f-]{36}-[A-Za-z0-9._-]{0,80}$' then raise exception 'Unexpected file location'; end if;
  select f.id into v_id from public.library_files f where f.store = p_store and f.sha256 = p_sha256;
  if v_id is not null then
    delete from public.pay_hidden h where h.kind = 'library' and h.row_key = v_id::text;
    return query select v_id, true;
    return;
  end if;
  insert into public.library_files (store, file_name, mime_type, size_bytes, sha256, storage_path, search_text, uploaded_by)
  values (p_store, left(p_name, 300), left(coalesce(nullif(p_mime, ''), 'application/octet-stream'), 120), p_size, p_sha256, p_path, left(p_name, 300), app.my_staff_id())
  returning library_files.id into v_id;
  perform app.log_change('library_file_added', 'library_files', v_id, null, jsonb_build_object('store', p_store, 'file', left(p_name, 200)));
  return query select v_id, false;
end $$;

-- what the AI has cost today, both readers together
create or replace function app.ai_spent_today() returns numeric language sql stable security definer set search_path = public as $$
  with d as (select date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' as since)
  select coalesce((select sum(usd) from public.extraction_runs, d where created_at >= d.since), 0)
       + coalesce((select sum(usd) from public.library_reads, d where created_at >= d.since), 0)
$$;
revoke all on function app.ai_spent_today() from public, anon, authenticated;

create or replace function public.ai_spend_today()
returns numeric language sql stable security definer set search_path = public as $$
  select case when app.is_admin() then app.ai_spent_today() end
$$;

create or replace function public.ai_read_allowed(p_doc uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare v_day numeric; v_per_doc numeric; v_per_hour numeric; v_me uuid := app.my_staff_id();
begin
  if not coalesce(app.my_role() in ('owner', 'admin', 'approver', 'accounts', 'sales', 'office'), false) then return 'Your role cannot read documents'; end if;
  select num into v_day from public.app_limits where key = 'ai_daily_usd';
  select num into v_per_doc from public.app_limits where key = 'ai_reads_per_document';
  select num into v_per_hour from public.app_limits where key = 'ai_reads_per_person_hour';
  if v_day is not null and app.ai_spent_today() >= v_day then return 'The daily limit for reading documents has been reached. It resets at midnight, or the administrator can raise it.'; end if;
  if v_per_doc is not null and (select count(*) from public.extraction_runs where document_id = p_doc and stage = 'first') >= v_per_doc then
    return 'This document has already been read ' || v_per_doc::int || ' times. Please review or reject it.';
  end if;
  if v_per_hour is not null and (select count(*) from public.extraction_runs where created_by = v_me and stage = 'first' and created_at > now() - interval '1 hour') >= v_per_hour then
    return 'Too many documents were read in the last hour. Please wait a little.';
  end if;
  return null;
end $$;

-- null = allowed; otherwise the reason. Stored files have their own count per hour (people drop certificates in batches).
create or replace function public.library_read_allowed(p_file uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare v_day numeric;
begin
  if not coalesce(app.my_role() in ('owner', 'admin', 'approver', 'accounts', 'sales', 'office'), false) then return 'Your role cannot read files'; end if;
  select num into v_day from public.app_limits where key = 'ai_daily_usd';
  if v_day is not null and app.ai_spent_today() >= v_day then return 'The daily limit for AI reading has been reached. The file is stored; press Read again tomorrow.'; end if;
  if (select count(*) from public.library_reads where file_id = p_file) >= 4 then return 'This file has already been read several times.'; end if;
  if (select count(*) from public.library_reads where created_by = app.my_staff_id() and created_at > now() - interval '1 hour') >= 200 then
    return 'Many files were read in the last hour. Please wait a little.';
  end if;
  return null;
end $$;

-- p_reads: [{model, input, output, usd}], one per AI call. A failed read keeps the file, with the reason.
create or replace function public.save_library_read(p_file uuid, p_title text, p_summary text, p_details jsonb, p_checks jsonb, p_text text, p_error text, p_reads jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare f public.library_files%rowtype;
begin
  perform app.require_adder();
  select * into f from public.library_files where id = p_file for update;
  if not found then raise exception 'No such file'; end if;
  insert into public.library_reads (file_id, model, input_tokens, output_tokens, usd, created_by)
  select p_file, left(x.model, 80), coalesce(x.input, 0), coalesce(x.output, 0), coalesce(x.usd, 0), app.my_staff_id()
    from jsonb_to_recordset(coalesce(p_reads, '[]')) as x(model text, input integer, output integer, usd numeric);
  if p_error is not null then
    -- what was read before is kept when a second attempt fails
    update public.library_files set read_status = case when f.read_status = 'read' then 'read' else 'failed' end, read_error = left(p_error, 300),
           search_text = case when f.read_status <> 'read' and coalesce(p_text, '') <> '' then left(p_text, 60000) else search_text end where id = p_file;
  else
    update public.library_files set read_status = 'read', read_error = null, read_at = now(), title = left(p_title, 200), summary = left(p_summary, 2000),
           details = coalesce(p_details, '{}'), checks = coalesce(p_checks, '[]'), search_text = left(coalesce(p_text, ''), 60000) where id = p_file;
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['archive_rows(text, jsonb, uuid)', 'add_library_file(text, text, text, bigint, text, text)', 'library_read_allowed(uuid)',
                           'save_library_read(uuid, text, text, jsonb, jsonb, text, text, jsonb)', 'ai_spend_today()', 'ai_read_allowed(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
