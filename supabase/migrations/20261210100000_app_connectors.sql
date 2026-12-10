-- Outside services (Apify, Lusha, any MCP server) the Digital Brain may use, and a record of every call made to them.
-- The key is stored encrypted (see lib/mail/crypto.ts). Both tables are read and written only by the server, after it has
-- checked that the person is an owner or administrator, so row level security is on with no policy.
create table if not exists public.app_connectors (
  id text primary key,
  name text not null,
  url text not null,
  auth_header text not null,
  auth_prefix text not null default '',
  key_enc text not null,
  enabled boolean not null default true,
  daily_limit integer not null default 50 check (daily_limit between 0 and 10000),
  tools jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.app_connectors enable row level security;

create table if not exists public.app_connector_calls (
  id bigint generated always as identity primary key,
  connector_id text not null references public.app_connectors(id) on delete cascade,
  tool text not null,
  arguments jsonb not null default '{}'::jsonb,
  status text not null check (status in ('waiting', 'running', 'ok', 'error', 'cancelled')),
  user_id uuid,
  chat_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists app_connector_calls_day on public.app_connector_calls (connector_id, created_at desc);
alter table public.app_connector_calls enable row level security;
