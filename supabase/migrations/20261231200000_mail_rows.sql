-- The lines of the Mailbox lists, remembered. Gmail allows 6,000 units a minute for one mailbox, and a list of 25 conversations cost about 1,000 because each one was
-- asked for again on every page. Gmail's own list (10 units) carries a change number per conversation: while it is the same, the remembered line is still right.
-- Who, subject, date and marks only: no text of a mail, and nothing from Spam, Trash or Drafts.
create table public.mail_rows (
  mailbox_id uuid not null references public.mailboxes (id) on delete cascade, gmail_thread_id text not null, history_id text not null,
  subject text not null, who text not null, last_name text not null, last_addr text not null, last_at timestamptz not null, unread boolean not null, starred boolean not null, messages integer not null,
  seen_at timestamptz not null default now(), primary key (mailbox_id, gmail_thread_id));
create index mail_rows_seen on public.mail_rows (seen_at);
alter table public.mail_rows enable row level security; -- no policy: only the server reads it, after checking that the person may see mail
revoke all on public.mail_rows from anon, authenticated;
