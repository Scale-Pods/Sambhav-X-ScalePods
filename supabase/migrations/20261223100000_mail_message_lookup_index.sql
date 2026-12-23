-- The mail copy asks "which of these Gmail message ids do we already hold for this mailbox?" for every batch it fetches:
--   select x.gmail_message_id from mail_messages x join mail_threads t on t.id = x.thread_id where t.mailbox_id = $1 and x.gmail_message_id = any($2)
-- The only index that holds the message id starts with thread_id, so it could not be used and each batch read the whole table
-- (20 to 100 seconds with 200,000+ messages), which slowed every page of the app. An index on the message id alone answers it at once.
-- On the live database this was built with "create index concurrently" (not possible inside a migration) so the site kept running.
create index if not exists mail_messages_gmail_message_id_idx on public.mail_messages (gmail_message_id);

-- mail_messages carried the same unique rule twice (thread_id, gmail_message_id): two names, two indexes kept up to date on every insert
alter table public.mail_messages drop constraint if exists mail_messages_thread_message_key;
