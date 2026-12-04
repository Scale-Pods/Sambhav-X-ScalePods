-- Mail copy into the database, done by the app (replaces the n8n "Email fetching" and "Live mail" flows for the mailboxes the app handles).
-- DRAFT: not applied until the owner says so.

-- one row per mailbox and month: what Gmail lists for the month against what is stored. This is the check that nothing was missed.
create table public.mail_backfill_months (
  mailbox_id   uuid not null references public.mailboxes (id) on delete cascade,
  month        date not null,
  gmail_count  int  not null,
  stored_count int  not null,
  complete     boolean not null default false,
  checked_at   timestamptz not null default now(),
  primary key (mailbox_id, month)
);
alter table public.mail_backfill_months enable row level security;
revoke all on public.mail_backfill_months from anon, authenticated;

alter table public.mailboxes add column archive_error text;

create index mail_messages_to_gin on public.mail_messages using gin (to_addresses);

insert into public.mail_internal_domains (domain) values ('sambhavpipes.com') on conflict do nothing;

-- the attachments of real client mail must not be readable by anyone who has a link
update storage.buckets set public = false where id = 'email-attachments';
