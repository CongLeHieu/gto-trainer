-- Run this in Supabase Dashboard -> SQL Editor.

create table if not exists public.ranges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null,
  data jsonb not null,             -- array of 169 frequencies (0..1)
  created_at timestamptz not null default now()
);

create table if not exists public.drill_results (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  position text not null,
  hand text not null,
  action text not null,
  correct_freq real not null,
  correct boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists drill_results_user_idx on public.drill_results(user_id, created_at desc);

alter table public.ranges enable row level security;
alter table public.drill_results enable row level security;

-- Each user only sees / writes their own rows.
drop policy if exists "own ranges" on public.ranges;
create policy "own ranges" on public.ranges
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own drills" on public.drill_results;
create policy "own drills" on public.drill_results
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Per-position accuracy (security_invoker so RLS of the caller applies).
create or replace view public.drill_stats with (security_invoker = on) as
  select position, count(*)::int as total, count(*) filter (where correct)::int as correct
  from public.drill_results
  group by position;
