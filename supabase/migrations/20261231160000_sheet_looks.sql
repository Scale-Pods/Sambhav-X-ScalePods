-- The stock sheets as they look: one picture per tab (colours, column widths, merged titles, hidden rows, notes and links), so the app can show
-- an exact copy of the client's Google Sheet. Filled by tools/sync/sheet_looks.py (read-only on the sheet). Same access as the other sheet copies.
create table public.sheet_looks (
  source_key text not null references public.sheet_sources(key) on delete cascade,
  tab text not null,
  position int not null,
  look jsonb not null,
  look_hash text not null,
  changed_at timestamptz not null default now(),
  checked_at timestamptz not null default now(),
  primary key (source_key, tab)
);
comment on table public.sheet_looks is 'One picture per tab of the stock sheets: cells with their style, column widths, merged cells, hidden rows. Replaced whenever the sheet changes; the sheet itself is never written to.';
alter table public.sheet_looks enable row level security;
revoke all on public.sheet_looks from anon, authenticated;
grant select on public.sheet_looks to authenticated;
create policy admin_read on public.sheet_looks for select to authenticated using ((select app.is_admin()));
