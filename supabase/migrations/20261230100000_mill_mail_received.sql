-- When the mill's "Dispatch details" mail arrives, the plates it lists are marked received against our open purchase orders, and a
-- notification says so. The mill's mail carries no PO number of ours, so a plate is matched by steel family, thickness and (where the order
-- has them) width and length, filling the oldest uploaded order first. Each mark is kept as an invoice line under the order: it can be
-- removed (with Undo), and the received figure stays editable. Nothing here touches stock: that still needs a person's approval.
-- Only mails that arrive from now on: figures already typed for older ones must not be counted twice.

alter table public.mill_invoices
  add column if not exists source text not null default 'manual' check (source in ('manual', 'mail')),
  add column if not exists receipt_id uuid references public.mill_receipts (id) on delete set null;

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null,
  title      text not null,
  body       text,
  href       text not null default '/',
  created_at timestamptz not null default now()
);
create index if not exists notifications_recent on public.notifications (created_at desc);
create table if not exists public.notification_seen (
  staff_id uuid primary key references public.staff (id) on delete cascade,
  seen_at  timestamptz not null default now()
);
alter table public.notifications enable row level security;
alter table public.notification_seen enable row level security;
revoke all on public.notifications, public.notification_seen from anon, authenticated;
grant select on public.notifications, public.notification_seen to authenticated;
drop policy if exists internal_read on public.notifications;
create policy internal_read on public.notifications for select to authenticated using ((select app.is_internal()));
drop policy if exists own_read on public.notification_seen;
create policy own_read on public.notification_seen for select to authenticated using (staff_id = (select app.my_staff_id()));

create or replace function public.see_notifications()
returns void language plpgsql security definer set search_path = public as $$
begin
  if app.my_staff_id() is null then return; end if;
  insert into public.notification_seen (staff_id, seen_at) values (app.my_staff_id(), now())
  on conflict (staff_id) do update set seen_at = now();
end $$;
revoke all on function public.see_notifications() from public, anon;
grant execute on function public.see_notifications() to authenticated;

-- "ASTM A36", "ASTM A36 PLATE / EN10025 S275JR (DUAL)", "SA387 GR22 CL 2", "GR 22", "16MO3", "GR 16M03": which steel is it. Null when unsure.
create or replace function app.grade_family(p text) returns text language sql immutable as $$
  select case
    when s ~ '16M03' then '16M03'
    when s ~ '387' and s ~ 'GR(ADE)?(11|12|22|91|5|9)' then 'CR' || substring(s from 'GR(?:ADE)?(11|12|22|91|5|9)')
    when s ~ '^GR(ADE)?(11|12|22|91|5|9)' then 'CR' || substring(s from '^GR(?:ADE)?(11|12|22|91|5|9)')
    when s ~ '(A36|SA36|S275)' then 'A36'
    when s ~ '516' then '516GR' || coalesce(substring(s from '516(?:GR)?(60|65|70)'), '70')
    when s ~ '537' then '537'
  end
  from (select regexp_replace(translate(upper(coalesce(p, '')), 'O', '0'), '[^A-Z0-9]', '', 'g') as s) x
$$;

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

-- a mail that is set aside takes back what it marked
create or replace function app.unapply_mill_receipt(p_receipt uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  i record;
begin
  for i in select id, items from public.mill_invoices where receipt_id = p_receipt and source = 'mail' loop
    update public.mill_po_lines p set received_kg = nullif(greatest(coalesce(p.received_kg, 0) - a.kg, 0), 0), pending_kg = p.ordered_kg - greatest(coalesce(p.received_kg, 0) - a.kg, 0)
      from (select (e ->> 'line_id')::uuid as line_id, sum((e ->> 'kg')::numeric) as kg from jsonb_array_elements(i.items) e group by 1) a where p.id = a.line_id;
    delete from public.mill_invoices where id = i.id;
  end loop;
end $$;
revoke all on function app.apply_mill_receipt(uuid), app.unapply_mill_receipt(uuid) from public, anon, authenticated;

-- a problem here must never stop the mail being read
create or replace function app.mill_receipt_marks() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'INSERT' and new.status = 'pending' then
      perform app.apply_mill_receipt(new.id);
    elsif tg_op = 'UPDATE' and new.status = 'rejected' and old.status = 'pending' then
      perform app.unapply_mill_receipt(new.id);
    end if;
  exception when others then
    raise warning 'mill mail % not marked: %', new.id, sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists mill_receipt_marks on public.mill_receipts;
create trigger mill_receipt_marks after insert or update of status on public.mill_receipts for each row execute function app.mill_receipt_marks();
