-- Run this in Supabase Dashboard -> SQL Editor.

create table if not exists public.ranges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 100),
  data jsonb not null              -- array of 169 frequencies (0..1)
    check (case when jsonb_typeof(data) = 'array' then jsonb_array_length(data) = 169 else false end),
  created_at timestamptz not null default now()
);
create index if not exists ranges_user_idx on public.ranges(user_id, created_at desc);

create table if not exists public.drill_results (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  position text not null check (length(position) <= 8),
  hand text not null check (length(hand) <= 4),
  action text not null check (action in ('raise', 'fold')),
  correct_freq real not null check (correct_freq between 0 and 1),
  correct boolean not null,
  created_at timestamptz not null default now()
);
create index if not exists drill_results_user_idx on public.drill_results(user_id, created_at desc);

alter table public.ranges enable row level security;
alter table public.drill_results enable row level security;

-- Each user only sees / writes their own rows. (select auth.uid()) is evaluated once per query, not per row.
drop policy if exists "own ranges" on public.ranges;
create policy "own ranges" on public.ranges
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "own drills" on public.drill_results;
create policy "own drills" on public.drill_results
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Per-position accuracy (security_invoker so RLS of the caller applies).
create or replace view public.drill_stats with (security_invoker = on) as
  select position, count(*)::int as total, count(*) filter (where correct)::int as correct
  from public.drill_results
  group by position;

-- Existing projects: `create table if not exists` does not add the new CHECK constraints to tables that
-- already exist. Add them with `alter table ... add constraint ... not valid;` if needed.
