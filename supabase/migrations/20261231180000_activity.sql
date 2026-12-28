-- Activity: who added, changed, archived or removed what, and when, across the whole app.
-- The history table already holds what the app's own actions record. This adds the actions that recorded nothing: whenever a signed-in person changes a row,
-- the database itself writes it down, so no screen can forget to. Automatic work (sheet copy, mail reading, Tally) has nobody signed in and is not recorded here.

-- Entries written by one press of a button carry exactly the same time (now() is the time of the transaction), which is how the page shows them as one line.
create index audit_log_people on public.audit_log (at desc) where actor_staff_id is not null;

-- a row as it is kept in the history: long texts and big structures are left out, the names, numbers and dates stay
create function app.brief(p jsonb) returns jsonb language sql immutable set search_path to '' as $$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(p) e where length(e.value::text) <= 200
$$;

create function app.audit_person() returns trigger language plpgsql security definer set search_path to 'public', 'app' as $$
declare v_staff uuid := app.my_staff_id(); v_old jsonb; v_new jsonb; v_id text;
begin
  if v_staff is null then return null; end if; -- a job, not a person
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  if tg_op = 'UPDATE' and v_old = v_new then return null; end if;
  v_id := coalesce(v_new, v_old) ->> 'id';
  insert into public.audit_log (actor_type, actor_staff_id, action, table_name, record_id, before_data, after_data)
  values ('staff', v_staff, lower(tg_op), tg_table_name, case when v_id ~ '^[0-9a-f-]{36}$' then v_id::uuid end, app.brief(v_old), app.brief(v_new));
  return null;
end $$;
revoke all on function app.brief(jsonb) from public;

do $$
declare t text;
begin
  foreach t in array array[
    'app_orders', 'app_order_lines', 'order_files', 'order_dispatches', 'order_hand_status',
    'pay_entries', 'pay_payments', 'pay_hidden', 'payment_reminders', 'customer_contacts',
    'mill_po_uploads', 'mill_po_lines', 'mill_invoices', 'mill_receipts', 'vehicle_weight_log',
    'stock_movements', 'count_sessions', 'count_lines', 'exceptions',
    'documents', 'drafts', 'library_files', 'gst_return_files',
    'market_companies', 'market_notes', 'party_conflicts', 'thread_classification',
    'alert_trigger_rules', 'sales_targets']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function app.audit_person()', t || '_person', t);
  end loop;
end $$;
