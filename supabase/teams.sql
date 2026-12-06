-- ProStats V2 – Mannschaften mit Kader (optional; ohne diese Tabelle speichert die App Teams in hall_presets)
create table if not exists public.teams (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  name       text not null,
  color      text not null default '#1D4ED8',
  players    jsonb not null default '[]'::jsonb,  -- [{ "nr": 7, "name": "Max Muster", "pos": "Flügel", "jahrgang": "2010" }]
  meta       jsonb not null default '{}'::jsonb   -- { "short": "U16", "jahrgang": "2010/11", "liga": "…", "saison": "25/26", "coach": "…" }
);
alter table public.teams add column if not exists meta jsonb not null default '{}'::jsonb;
create index if not exists teams_user_idx on public.teams (user_id);
revoke all on public.teams from anon;
grant select, insert, update, delete on public.teams to authenticated;
alter table public.teams enable row level security;
drop policy if exists "teams_own" on public.teams;
create policy "teams_own" on public.teams for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
