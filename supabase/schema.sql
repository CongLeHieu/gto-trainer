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

-- B-84: the cash RFI trainer's drill_results table and drill_stats view (unused since B-67) are gone.
-- Idempotent: dropping the view first, then the table (its policy, index and constraints go with it).
drop view if exists public.drill_stats;
drop table if exists public.drill_results;

alter table public.ranges enable row level security;

-- Each user only sees / writes their own rows. (select auth.uid()) is evaluated once per query, not per row.
drop policy if exists "own ranges" on public.ranges;
create policy "own ranges" on public.ranges
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Existing projects: `create table if not exists` does not add CHECK constraints to tables that already
-- exist. Add any that are missing (NOT VALID: old rows are not re-checked, new writes are). Idempotent.
do $$
declare
  c record;
begin
  for c in select * from (values
    ('ranges', 'ranges_name_check', 'check (length(name) between 1 and 100)'),
    ('ranges', 'ranges_data_check', 'check (case when jsonb_typeof(data) = ''array'' then jsonb_array_length(data) = 169 else false end)')
  ) as t(tbl, name, def)
  loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = ('public.' || c.tbl)::regclass and conname = c.name
    ) then
      execute format('alter table public.%I add constraint %I %s not valid', c.tbl, c.name, c.def);
    end if;
  end loop;
end $$;

-- Table privileges. Newer Supabase projects do not auto-grant Data API access on new tables,
-- so grant exactly what the app needs to signed-in users; anonymous users get nothing (RLS still applies).
revoke all on public.ranges from anon;
revoke all on public.ranges from authenticated;
grant select, insert, update, delete on public.ranges to authenticated;

-- ---------------------------------------------------------------------------------------------
-- B-1: tournament settings (one row per user). Idempotent.
-- settings = { v: <version>, updatedAt, settings: TournamentSettings } (validated client-side in src/lib/tournament.ts).
create table if not exists public.tournament_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  settings jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.tournament_settings enable row level security;

drop policy if exists "own tournament settings" on public.tournament_settings;
create policy "own tournament settings" on public.tournament_settings
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Shape / size check, defined only here (added when missing, for new and existing tables). The client caps the
-- account copy at MAX_SETTINGS_BYTES = 500,000 characters (src/lib/tournament.ts); 2 MB is the server-side backstop.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.tournament_settings'::regclass and conname = 'tournament_settings_settings_check'
  ) then
    alter table public.tournament_settings add constraint tournament_settings_settings_check
      check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 2000000) not valid;
  end if;
end $$;

revoke all on public.tournament_settings from anon;
revoke all on public.tournament_settings from authenticated;
grant select, insert, update, delete on public.tournament_settings to authenticated;

-- ---------------------------------------------------------------------------------------------
-- B-6: tournament drill decisions (one row per answered hand). Idempotent.
-- ev_loss_bb / stake_bb: EV lost / EV at stake in bb (ICM spots: bb-equivalent at the hero's own marginal chip value, capped at 1000);
-- ev_loss_icm: ICM spots only, EV lost as a share of the prize pool (0..1). spot = compact spot summary (src/lib/drill.ts).
create table if not exists public.drill_decisions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  session_id uuid not null,
  stage text not null,
  node text not null,
  hand text not null,
  action text not null,
  grade text not null,
  ev_loss_bb real not null,
  stake_bb real not null,
  ev_loss_icm double precision,
  spot jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists drill_decisions_user_idx on public.drill_decisions(user_id, created_at desc);
-- Session report (src/lib/db.ts loadDrillSession): one session's rows of a user, oldest first.
create index if not exists drill_decisions_session_idx on public.drill_decisions(user_id, session_id, created_at);

alter table public.drill_decisions enable row level security;

drop policy if exists "own drill decisions" on public.drill_decisions;
create policy "own drill decisions" on public.drill_decisions
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- B-59 (DRILL-1): the 'mid' drill stage. A stage check from before it (without 'mid') is dropped here and re-added
-- with 'mid' by the loop below; on every later run nothing happens.
do $$ begin
  if exists (select 1 from pg_constraint where conrelid = 'public.drill_decisions'::regclass
             and conname = 'drill_decisions_stage_check' and pg_get_constraintdef(oid) not like '%''mid''%') then
    alter table public.drill_decisions drop constraint drill_decisions_stage_check;
  end if;
end $$;

-- The 1000bb limit of drill_decisions_ev_check is mirrored in src/lib/drill.ts (RECORD_MAX_BB): change both together.
do $$
declare
  c record;
begin
  for c in select * from (values
    ('drill_decisions_stage_check', 'check (stage in (''early'', ''mid'', ''bubble'', ''itm'', ''finalTable''))'),
    ('drill_decisions_node_check', 'check (node in (''open'', ''call''))'),
    ('drill_decisions_hand_check', 'check (length(hand) between 2 and 3)'),
    ('drill_decisions_action_check', 'check (action in (''shove'', ''call'', ''fold''))'),
    ('drill_decisions_grade_check', 'check (grade in (''best'', ''correct'', ''inaccuracy'', ''mistake'', ''blunder''))'),
    ('drill_decisions_ev_check', 'check (ev_loss_bb >= 0 and ev_loss_bb <= 1000 and stake_bb >= 0 and stake_bb <= 1000)'),
    ('drill_decisions_icm_check', 'check (ev_loss_icm is null or (ev_loss_icm >= 0 and ev_loss_icm <= 1))'),
    ('drill_decisions_spot_check', 'check (jsonb_typeof(spot) = ''object'' and octet_length(spot::text) <= 4000)')
  ) as t(name, def)
  loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = 'public.drill_decisions'::regclass and conname = c.name
    ) then
      execute format('alter table public.drill_decisions add constraint %I %s', c.name, c.def);
    end if;
  end loop;
end $$;

revoke all on public.drill_decisions from anon;
revoke all on public.drill_decisions from authenticated;
grant select, insert, delete on public.drill_decisions to authenticated;

-- B-24 (DRILL-1): retention, keep the newest 5,000 decisions per user. The 5,000 ("offset 4999") is mirrored in
-- src/lib/drill.ts (DRILL_DB_KEEP): change both together. Runs as the inserting user (security invoker), under the
-- "own drill decisions" policy and the delete grant above; the subquery uses drill_decisions_user_idx.
create or replace function public.drill_decisions_trim() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id % 50 = 0 then  -- about 1 insert in 50: a user ends at most ~a few hundred rows above the limit
    delete from public.drill_decisions d
    where d.user_id = new.user_id
      and d.created_at < (select x.created_at from public.drill_decisions x where x.user_id = new.user_id
                          order by x.created_at desc offset 4999 limit 1);
  end if;
  return null;
end $$;
revoke all on function public.drill_decisions_trim() from public, anon, authenticated;
drop trigger if exists drill_decisions_trim on public.drill_decisions;
create trigger drill_decisions_trim after insert on public.drill_decisions
  for each row execute function public.drill_decisions_trim();

-- ---------------------------------------------------------------------------------------------
-- T-9: custom drills (one row per saved drill). Idempotent. Private to their owner: sharing is a self-contained link
-- (src/lib/customDrill.ts), never a row other users can read.
-- data = { v, name, note?, settings: <tournament settings envelope>, config } (validated client-side on every read).
create table if not exists public.custom_drills (
  id uuid primary key,             -- made by the client, so a drill saved on a device keeps its id in the account
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists custom_drills_user_idx on public.custom_drills(user_id, updated_at desc);

alter table public.custom_drills enable row level security;

drop policy if exists "own custom drills" on public.custom_drills;
create policy "own custom drills" on public.custom_drills
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- 500 KB: a pasted payout table of 10,000 places is about 150 KB.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.custom_drills'::regclass and conname = 'custom_drills_data_check'
  ) then
    alter table public.custom_drills add constraint custom_drills_data_check
      check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 500000);
  end if;
end $$;

revoke all on public.custom_drills from anon;
revoke all on public.custom_drills from authenticated;
grant select, insert, update, delete on public.custom_drills to authenticated;

-- ---------------------------------------------------------------------------------------------
-- B-45b: preflop drill 15-60bb decisions (one row per answered hand). Idempotent. Own table: node kinds and actions differ
-- from drill_decisions (shove / call / fold). ev_loss_bb / stake_bb: bb (ICM: bb-equivalent), capped at 1000.
-- spot = compact spot summary (src/lib/drillPreflopHistory.ts PfdSpotSummary; validated client-side on every read).
create table if not exists public.preflop_decisions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  session_id uuid not null,
  node text not null,
  stack_bb real not null,
  model text not null,
  hand text not null,
  action text not null,
  best text not null,
  grade text not null,
  ev_loss_bb real not null,
  stake_bb real not null,
  spot jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists preflop_decisions_user_idx on public.preflop_decisions(user_id, created_at desc);

alter table public.preflop_decisions enable row level security;

drop policy if exists "own preflop decisions" on public.preflop_decisions;
create policy "own preflop decisions" on public.preflop_decisions
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter table public.preflop_decisions drop constraint if exists preflop_decisions_node_check;
alter table public.preflop_decisions drop constraint if exists preflop_decisions_node_v2_check;
do $$
declare
  c record;
begin
  for c in select * from (values
    -- v2: the nodes after an SB limp (B-46). v3: after a cold call (B-47). A changed list needs a new name: an existing constraint is never rewritten.
    ('preflop_decisions_node_v3_check', 'check (node in (''rfi'', ''vsRaise'', ''vsJam'', ''vs3bet'', ''vs3betJam'', ''vs4bet'', ''vs4betJam'', ''vs5bet'', ''vsLimp'', ''vsIso'', ''vsLimpJam'', ''vsLimpRaise'', ''vsCall'', ''cold3bet'', ''coldJam'', ''vsSqueeze'', ''callVsSqueeze'', ''squeezeVsJam'', ''squeezeVsCallJam'', ''vsSqueezeJam'', ''callVsSqueezeJam''))'),
    ('preflop_decisions_stack_check', 'check (stack_bb >= 1 and stack_bb <= 1000)'),
    ('preflop_decisions_model_check', 'check (model in (''chipEV'', ''icm''))'),
    ('preflop_decisions_hand_check', 'check (length(hand) between 2 and 3)'),
    ('preflop_decisions_action_check', 'check (action in (''fold'', ''call'', ''raise'', ''allin'') and best in (''fold'', ''call'', ''raise'', ''allin''))'),
    ('preflop_decisions_grade_check', 'check (grade in (''best'', ''correct'', ''inaccuracy'', ''mistake'', ''blunder''))'),
    ('preflop_decisions_ev_check', 'check (ev_loss_bb >= 0 and ev_loss_bb <= 1000 and stake_bb >= 0 and stake_bb <= 1000)'),
    ('preflop_decisions_spot_check', 'check (jsonb_typeof(spot) = ''object'' and octet_length(spot::text) <= 2000)')
  ) as t(name, def)
  loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = 'public.preflop_decisions'::regclass and conname = c.name
    ) then
      execute format('alter table public.preflop_decisions add constraint %I %s', c.name, c.def);
    end if;
  end loop;
end $$;

revoke all on public.preflop_decisions from anon;
revoke all on public.preflop_decisions from authenticated;
grant select, insert, delete on public.preflop_decisions to authenticated;

-- Retention: the newest 5,000 per user, as drill_decisions_trim ("offset 4999" = src/lib/drillPreflopHistory.ts PFD_DB_KEEP).
create or replace function public.preflop_decisions_trim() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id % 50 = 0 then
    delete from public.preflop_decisions d
    where d.user_id = new.user_id
      and d.created_at < (select x.created_at from public.preflop_decisions x where x.user_id = new.user_id
                          order by x.created_at desc offset 4999 limit 1);
  end if;
  return null;
end $$;
revoke all on function public.preflop_decisions_trim() from public, anon, authenticated;
drop trigger if exists preflop_decisions_trim on public.preflop_decisions;
create trigger preflop_decisions_trim after insert on public.preflop_decisions
  for each row execute function public.preflop_decisions_trim();

-- ---------------------------------------------------------------------------------------------
-- T-11e: graded decisions of the hands against the bots (one row per decision, `hand_id` joins those of a hand). Idempotent.
-- spot = compact summary (src/lib/play/botHistory.ts BotSpotSummary; validated client-side on every read).
create table if not exists public.bot_decisions (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  hand_id uuid not null,
  street text not null,
  facing boolean not null,
  bot text not null,
  hand text not null,
  action text not null,
  best text not null,
  grade text not null,
  ev_loss_bb real not null,
  pot_bb real not null,
  spot jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists bot_decisions_user_idx on public.bot_decisions(user_id, created_at desc);

alter table public.bot_decisions enable row level security;

drop policy if exists "own bot decisions" on public.bot_decisions;
create policy "own bot decisions" on public.bot_decisions
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

do $$
declare
  c record;
begin
  for c in select * from (values
    ('bot_decisions_street_check', 'check (street in (''preflop'', ''flop'', ''turn'', ''river''))'),
    ('bot_decisions_bot_check', 'check (length(bot) between 1 and 20)'),
    ('bot_decisions_hand_check', 'check (length(hand) between 2 and 3)'),
    ('bot_decisions_action_check', 'check (action in (''fold'', ''check'', ''call'', ''bet'', ''raise'', ''allin'') and best in (''fold'', ''check'', ''call'', ''bet'', ''raise'', ''allin''))'),
    ('bot_decisions_grade_check', 'check (grade in (''best'', ''correct'', ''inaccuracy'', ''mistake'', ''blunder''))'),
    ('bot_decisions_ev_check', 'check (ev_loss_bb >= 0 and ev_loss_bb <= 1000 and pot_bb >= 0 and pot_bb <= 1000)'),
    ('bot_decisions_spot_check', 'check (jsonb_typeof(spot) = ''object'' and octet_length(spot::text) <= 2000)')
  ) as t(name, def)
  loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = 'public.bot_decisions'::regclass and conname = c.name
    ) then
      execute format('alter table public.bot_decisions add constraint %I %s', c.name, c.def);
    end if;
  end loop;
end $$;

revoke all on public.bot_decisions from anon;
revoke all on public.bot_decisions from authenticated;
grant select, insert, delete on public.bot_decisions to authenticated;

-- Retention: the newest 5,000 per user, as drill_decisions_trim ("offset 4999" = src/lib/play/botHistory.ts BOT_DB_KEEP).
create or replace function public.bot_decisions_trim() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id % 50 = 0 then
    delete from public.bot_decisions d
    where d.user_id = new.user_id
      and d.created_at < (select x.created_at from public.bot_decisions x where x.user_id = new.user_id
                          order by x.created_at desc offset 4999 limit 1);
  end if;
  return null;
end $$;
revoke all on function public.bot_decisions_trim() from public, anon, authenticated;
drop trigger if exists bot_decisions_trim on public.bot_decisions;
create trigger bot_decisions_trim after insert on public.bot_decisions
  for each row execute function public.bot_decisions_trim();

-- ---------------------------------------------------------------------------------------------
-- T-8b: scored preflop decisions of the player's own tournament hands ("Soi hand", kept only when the player asks). One row per
-- decision: (hand_no, seq); importing a hand again replaces its rows. Idempotent. No opponent names, no hand history text.
-- spot = compact summary (src/lib/realHands.ts RealDecision; validated client-side on every read).
create table if not exists public.hand_decisions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  hand_no text not null,
  seq smallint not null,
  played_at timestamptz,
  src text not null,
  kind text not null,
  band text not null,
  hand text not null,
  action text not null,
  best text not null,
  grade text not null,
  ev_loss_bb real not null,
  model text not null,
  spot jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, hand_no, seq)
);
create index if not exists hand_decisions_user_idx on public.hand_decisions(user_id, played_at desc nulls last);

alter table public.hand_decisions enable row level security;

drop policy if exists "own hand decisions" on public.hand_decisions;
create policy "own hand decisions" on public.hand_decisions
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

do $$
declare
  c record;
begin
  for c in select * from (values
    ('hand_decisions_no_check', 'check (length(hand_no) between 1 and 60 and seq between 0 and 50)'),
    ('hand_decisions_src_check', 'check (src in (''pushfold'', ''preflop''))'),
    ('hand_decisions_kind_check', 'check (length(kind) between 1 and 30 and length(band) between 1 and 20)'),
    ('hand_decisions_hand_check', 'check (length(hand) between 2 and 3)'),
    ('hand_decisions_action_check', 'check (action in (''fold'', ''call'', ''raise'', ''allin'') and best in (''fold'', ''call'', ''raise'', ''allin''))'),
    ('hand_decisions_grade_check', 'check (grade in (''best'', ''correct'', ''inaccuracy'', ''mistake'', ''blunder''))'),
    ('hand_decisions_ev_check', 'check (ev_loss_bb >= 0 and ev_loss_bb <= 1000)'),
    ('hand_decisions_model_check', 'check (model in (''chip'', ''bounty'', ''icm''))'),
    ('hand_decisions_spot_check', 'check (jsonb_typeof(spot) = ''object'' and octet_length(spot::text) <= 2000)')
  ) as t(name, def)
  loop
    if not exists (
      select 1 from pg_constraint
      where conrelid = 'public.hand_decisions'::regclass and conname = c.name
    ) then
      execute format('alter table public.hand_decisions add constraint %I %s', c.name, c.def);
    end if;
  end loop;
end $$;

revoke all on public.hand_decisions from anon;
revoke all on public.hand_decisions from authenticated;
grant select, insert, update, delete on public.hand_decisions to authenticated;

-- Retention: the latest 5,000 played per user ("offset 5000" = src/lib/realHands.ts REAL_DB_KEEP), once per saved batch.
create or replace function public.hand_decisions_trim() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.hand_decisions d
  using (
    select x.hand_no, x.seq from public.hand_decisions x where x.user_id = (select auth.uid())
    order by coalesce(x.played_at, x.created_at) desc, x.hand_no desc, x.seq desc offset 5000
  ) gone
  where d.user_id = (select auth.uid()) and d.hand_no = gone.hand_no and d.seq = gone.seq;
  return null;
end $$;
revoke all on function public.hand_decisions_trim() from public, anon, authenticated;

drop trigger if exists hand_decisions_trim on public.hand_decisions;
create trigger hand_decisions_trim after insert on public.hand_decisions
  for each statement execute function public.hand_decisions_trim();
