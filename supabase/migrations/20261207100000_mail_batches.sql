-- The AI batches that are waiting for an answer (older mail is analysed in batches, at half the price).
-- Read and written only by the server's own jobs, so row level security is on with no policy.
create table if not exists public.mail_batches (
  id text primary key,
  kind text not null check (kind in ('category', 'outcome')),
  requests integer not null,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
alter table public.mail_batches enable row level security;
