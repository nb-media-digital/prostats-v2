-- ProStats V2 – Datenbank (einmal im Supabase SQL-Editor ausfuehren)
-- Videos werden NICHT hochgeladen. Hier liegen nur Spieldaten (Kalibrierung, Scan, Bericht, Koerbe).

create table if not exists public.games (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  datum          date,
  heim           text not null default '',
  gast           text not null default '',
  halle          text not null default '',
  video_name     text,
  video_size     bigint,
  video_duration double precision,
  calibration    jsonb,
  scan           jsonb,
  report         jsonb,
  report_swap    boolean not null default false,
  events         jsonb,
  progress       jsonb not null default '{}'::jsonb
);

create index if not exists games_user_updated_idx on public.games (user_id, updated_at desc);

create table if not exists public.hall_presets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null,
  calibration jsonb not null,
  created_at  timestamptz not null default now()
);

create index if not exists hall_presets_user_idx on public.hall_presets (user_id);

-- updated_at automatisch setzen
create or replace function public.ps2_touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists games_touch on public.games;
create trigger games_touch before update on public.games
  for each row execute function public.ps2_touch_updated_at();

-- Zugriff fuer eingeloggte Nutzer ueber die API (die Zeilen filtert RLS unten)
revoke all on public.games, public.hall_presets from anon;
grant select, insert, update, delete on public.games, public.hall_presets to authenticated;
revoke execute on function public.ps2_touch_updated_at() from public, anon, authenticated;

-- Jeder sieht nur seine eigenen Daten
alter table public.games enable row level security;
alter table public.hall_presets enable row level security;

drop policy if exists "games_select_own" on public.games;
drop policy if exists "games_insert_own" on public.games;
drop policy if exists "games_update_own" on public.games;
drop policy if exists "games_delete_own" on public.games;
create policy "games_select_own" on public.games for select to authenticated using ((select auth.uid()) = user_id);
create policy "games_insert_own" on public.games for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "games_update_own" on public.games for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "games_delete_own" on public.games for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "presets_select_own" on public.hall_presets;
drop policy if exists "presets_insert_own" on public.hall_presets;
drop policy if exists "presets_update_own" on public.hall_presets;
drop policy if exists "presets_delete_own" on public.hall_presets;
create policy "presets_select_own" on public.hall_presets for select to authenticated using ((select auth.uid()) = user_id);
create policy "presets_insert_own" on public.hall_presets for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "presets_update_own" on public.hall_presets for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "presets_delete_own" on public.hall_presets for delete to authenticated using ((select auth.uid()) = user_id);
