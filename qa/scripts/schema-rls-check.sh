#!/usr/bin/env bash
# Applies supabase/schema.sql twice to a scratch local Postgres DB with a minimal Supabase auth stub,
# then checks tournament_settings RLS (own row only) as two impersonated users, and no anon access.
# Usage (as a user that can run psql against a local cluster): bash qa/scripts/schema-rls-check.sh
set -euo pipefail
DB=gto_schema_check
SCHEMA="$(cd "$(dirname "$0")/../.." && pwd)/supabase/schema.sql"
psql -q -v ON_ERROR_STOP=1 -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -q -v ON_ERROR_STOP=1 -d $DB <<'SQL'
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
SQL
psql -q -v ON_ERROR_STOP=1 -d $DB -f "$SCHEMA"
# DRILL-1: simulate a database migrated before B-59 (stage check without 'mid'); the next run must replace it.
psql -q -v ON_ERROR_STOP=1 -d $DB -c "alter table public.drill_decisions drop constraint drill_decisions_stage_check" \
  -c "alter table public.drill_decisions add constraint drill_decisions_stage_check check (stage in ('early', 'bubble', 'itm', 'finalTable'))"
psql -q -v ON_ERROR_STOP=1 -d $DB -f "$SCHEMA"
psql -q -v ON_ERROR_STOP=1 -d $DB -f "$SCHEMA"   # idempotent: second run must succeed
echo "schema applied twice: OK"
psql -v ON_ERROR_STOP=1 -d $DB -At -c "select 'stage check has mid: ' || (pg_get_constraintdef(oid) like '%''mid''%') from pg_constraint where conname = 'drill_decisions_stage_check'"
psql -v ON_ERROR_STOP=1 -d $DB -At <<'SQL'
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.tournament_settings (settings) values ('{"v":1,"settings":{}}');
-- upsert own row
insert into public.tournament_settings (user_id, settings) values ('00000000-0000-0000-0000-00000000000a', '{"v":1,"settings":{"x":1}}')
  on conflict (user_id) do update set settings = excluded.settings;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.tournament_settings (settings) values ('{"v":1,"settings":{"y":2}}');
select 'B sees rows: ' || count(*) from public.tournament_settings;
select 'B sees A: ' || count(*) from public.tournament_settings where user_id = '00000000-0000-0000-0000-00000000000a';
update public.tournament_settings set settings = '{}' where user_id = '00000000-0000-0000-0000-00000000000a';
select 'A row untouched by B: ' || (select count(*) from public.tournament_settings);
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'A sees own settings: ' || (settings->'settings'->>'x') from public.tournament_settings;
savepoint s1;
do $$ begin
  begin
    insert into public.tournament_settings (user_id, settings) values ('00000000-0000-0000-0000-00000000000b', '{}');
    raise exception 'FAIL: A wrote B row';
  exception when insufficient_privilege then raise notice 'A cannot write B row: OK';
  end;
end $$;
do $$ begin
  begin
    insert into public.tournament_settings (settings) values ('[]');
    raise exception 'FAIL: non-object accepted';
  exception when check_violation then raise notice 'non-object settings rejected: OK';
  end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform 1 from public.tournament_settings;
    raise exception 'FAIL: anon can read';
  exception when insufficient_privilege then raise notice 'anon has no access: OK';
  end;
end $$;
rollback;
SQL
# B-6: drill_decisions — own rows only, CHECK constraints, no anon access.
psql -v ON_ERROR_STOP=1 -d $DB -At <<'SQL'
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.drill_decisions (session_id, stage, node, hand, action, grade, ev_loss_bb, stake_bb, ev_loss_icm, spot)
  values ('00000000-0000-0000-0000-000000000001', 'bubble', 'call', 'AJo', 'call', 'mistake', 0.4, 0.4, 0.0003, '{"n":8}');
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into public.drill_decisions (session_id, stage, node, hand, action, grade, ev_loss_bb, stake_bb, spot)
  values ('00000000-0000-0000-0000-000000000002', 'early', 'open', 'K9s', 'shove', 'best', 0, 1.2, '{"n":8}');
select 'B sees drill rows: ' || count(*) from public.drill_decisions;
delete from public.drill_decisions where hand = 'AJo';
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'A drill rows after B delete: ' || count(*) from public.drill_decisions;
do $$ begin
  begin
    insert into public.drill_decisions (user_id, session_id, stage, node, hand, action, grade, ev_loss_bb, stake_bb, spot)
      values ('00000000-0000-0000-0000-00000000000b', gen_random_uuid(), 'early', 'open', 'AA', 'shove', 'best', 0, 1, '{}');
    raise exception 'FAIL: A wrote a B drill row';
  exception when insufficient_privilege then raise notice 'A cannot write B drill row: OK';
  end;
end $$;
do $$ begin
  begin
    insert into public.drill_decisions (session_id, stage, node, hand, action, grade, ev_loss_bb, stake_bb, spot)
      values (gen_random_uuid(), 'early', 'open', 'AA', 'raise', 'best', 0, 1, '{}');
    raise exception 'FAIL: bad action accepted';
  exception when check_violation then raise notice 'bad drill action rejected: OK';
  end;
end $$;
do $$ begin
  begin
    update public.drill_decisions set grade = 'best';
    raise exception 'FAIL: update allowed';
  exception when insufficient_privilege then raise notice 'drill rows are append-only (no update): OK';
  end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform 1 from public.drill_decisions;
    raise exception 'FAIL: anon can read drill rows';
  exception when insufficient_privilege then raise notice 'anon has no drill access: OK';
  end;
end $$;
rollback;
SQL
# DRILL-1 (B-59 / B-24): 'mid' accepted, unknown stage rejected, retention trims only the inserting user, the trim
# function cannot be executed by API roles (so not through /rest/v1/rpc).
psql -v ON_ERROR_STOP=1 -d $DB -At <<'SQL'
begin;
-- 5,060 old rows of A and 10 of B, inserted as the owner with the trigger off.
alter table public.drill_decisions disable trigger drill_decisions_trim;
insert into public.drill_decisions (user_id, session_id, stage, node, hand, action, grade, ev_loss_bb, stake_bb, spot, created_at)
  select '00000000-0000-0000-0000-00000000000a', gen_random_uuid(), 'mid', 'open', 'AA', 'shove', 'best', 0, 1, '{}', now() - make_interval(secs => 10000 - i)
  from generate_series(1, 5060) i;
insert into public.drill_decisions (user_id, session_id, stage, node, hand, action, grade, ev_loss_bb, stake_bb, spot, created_at)
  select '00000000-0000-0000-0000-00000000000b', gen_random_uuid(), 'bubble', 'call', 'KK', 'call', 'best', 0, 1, '{}', now() - make_interval(secs => 20000 - i)
  from generate_series(1, 10) i;
alter table public.drill_decisions enable trigger drill_decisions_trim;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ declare k int := 0; begin
  -- Insert as A until an insert hits id % 50 = 0 (the trim runs on that one).
  loop
    k := k + 1;
    insert into public.drill_decisions (session_id, stage, node, hand, action, grade, ev_loss_bb, stake_bb, spot)
      values (gen_random_uuid(), 'mid', 'open', 'QQ', 'shove', 'best', 0, 1, '{}');
    exit when (select max(id) from public.drill_decisions) % 50 = 0 or k > 60;
  end loop;
  if (select count(*) from public.drill_decisions) > 5049 then raise exception 'FAIL: A not trimmed (% rows)', (select count(*) from public.drill_decisions); end if;
  raise notice 'mid insert OK; A trimmed to % rows (<= 5049): OK', (select count(*) from public.drill_decisions);
end $$;
do $$ begin
  begin
    insert into public.drill_decisions (session_id, stage, node, hand, action, grade, ev_loss_bb, stake_bb, spot)
      values (gen_random_uuid(), 'late', 'open', 'AA', 'shove', 'best', 0, 1, '{}');
    raise exception 'FAIL: stage late accepted';
  exception when check_violation then raise notice 'stage late rejected: OK';
  end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'B rows untouched (10): ' || count(*) from public.drill_decisions;
reset role;
select 'trim executable by authenticated/anon/public: ' || has_function_privilege('authenticated', 'public.drill_decisions_trim()', 'execute')
  || '/' || has_function_privilege('anon', 'public.drill_decisions_trim()', 'execute');
rollback;
SQL
# T-9: custom_drills — own rows only (also through an upsert on another user's id), data check, no anon access.
psql -v ON_ERROR_STOP=1 -d $DB -At <<'SQL'
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.custom_drills (id, data) values ('00000000-0000-0000-0000-000000000001', '{"v":1}');
insert into public.custom_drills (id, user_id, data) values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', '{"v":1,"name":"x"}')
  on conflict (id) do update set data = excluded.data, user_id = excluded.user_id;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  if exists (select 1 from public.custom_drills) then raise exception 'FAIL: B sees A custom drills'; end if;
  begin
    insert into public.custom_drills (id, data) values ('00000000-0000-0000-0000-000000000001', '{"v":1,"name":"b"}')
      on conflict (id) do update set data = excluded.data, user_id = excluded.user_id;
    raise exception 'FAIL: B took over A custom drill';
  exception when insufficient_privilege then raise notice 'B cannot take over A custom drill: OK';
  end;
  begin
    insert into public.custom_drills (id, data) values (gen_random_uuid(), '[]');
    raise exception 'FAIL: non-object custom drill accepted';
  exception when check_violation then raise notice 'bad custom drill rejected: OK';
  end;
end $$;
delete from public.custom_drills;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'A custom drill after B: ' || (data->>'name') from public.custom_drills;
reset role;
set local role anon;
do $$ begin
  perform 1 from public.custom_drills;
  raise exception 'FAIL: anon can read custom drills';
exception when insufficient_privilege then raise notice 'anon has no custom drill access: OK';
end $$;
rollback;
SQL
# B-45b: preflop_decisions — own rows only, checks, retention, no anon access, no update.
psql -v ON_ERROR_STOP=1 -d $DB -At <<'SQL'
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.preflop_decisions (session_id, node, stack_bb, model, hand, action, best, grade, ev_loss_bb, stake_bb, spot, created_at)
  select '00000000-0000-0000-0000-000000000001', 'vsRaise', 30, 'chipEV', 'AJo', 'raise', 'call', 'mistake', 0.4, 0.4, '{"n":8}', now() - i * interval '1 second'
  from generate_series(1, 5100) i;
select 'A rows after the trim (5000..5050): ' || count(*) from public.preflop_decisions;
do $$ begin
  begin
    update public.preflop_decisions set grade = 'best';
    raise exception 'FAIL: update allowed';
  exception when insufficient_privilege then raise notice 'no update: OK';
  end;
  begin
    insert into public.preflop_decisions (user_id, session_id, node, stack_bb, model, hand, action, best, grade, ev_loss_bb, stake_bb, spot)
      values ('00000000-0000-0000-0000-00000000000b', gen_random_uuid(), 'rfi', 30, 'icm', 'AA', 'fold', 'raise', 'blunder', 1, 1, '{}');
    raise exception 'FAIL: A wrote B row';
  exception when insufficient_privilege then raise notice 'A cannot write B preflop row: OK';
  end;
  begin
    insert into public.preflop_decisions (session_id, node, stack_bb, model, hand, action, best, grade, ev_loss_bb, stake_bb, spot)
      values (gen_random_uuid(), 'open', 30, 'icm', 'AA', 'fold', 'raise', 'blunder', 1, 1, '{}');
    raise exception 'FAIL: bad node accepted';
  exception when check_violation then raise notice 'bad preflop node rejected: OK';
  end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'B sees A preflop rows (0): ' || count(*) from public.preflop_decisions;
reset role;
set local role anon;
do $$ begin
  perform 1 from public.preflop_decisions;
  raise exception 'FAIL: anon can read preflop decisions';
exception when insufficient_privilege then raise notice 'anon has no preflop access: OK';
end $$;
rollback;
SQL
# T-11e: bot_decisions — own rows only, checks, retention, no anon access, no update.
psql -v ON_ERROR_STOP=1 -d $DB -At <<'SQL'
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.bot_decisions (hand_id, street, facing, bot, hand, action, best, grade, ev_loss_bb, pot_bb, spot, created_at)
  select '00000000-0000-0000-0000-000000000001', 'turn', true, 'gto', 'AJo', 'call', 'fold', 'mistake', 2.5, 20, '{"spot":"btn40"}', now() - i * interval '1 second'
  from generate_series(1, 5100) i;
select 'A bot rows after the trim (5000..5050): ' || count(*) from public.bot_decisions;
do $$ begin
  begin
    update public.bot_decisions set grade = 'best';
    raise exception 'FAIL: update allowed';
  exception when insufficient_privilege then raise notice 'no update: OK';
  end;
  begin
    insert into public.bot_decisions (user_id, hand_id, street, facing, bot, hand, action, best, grade, ev_loss_bb, pot_bb, spot)
      values ('00000000-0000-0000-0000-00000000000b', gen_random_uuid(), 'flop', false, 'gto', 'AA', 'check', 'bet', 'blunder', 1, 1, '{}');
    raise exception 'FAIL: A wrote B row';
  exception when insufficient_privilege then raise notice 'A cannot write B bot row: OK';
  end;
  begin
    insert into public.bot_decisions (hand_id, street, facing, bot, hand, action, best, grade, ev_loss_bb, pot_bb, spot)
      values (gen_random_uuid(), 'showdown', false, 'gto', 'AA', 'check', 'bet', 'blunder', 1, 1, '{}');
    raise exception 'FAIL: bad street accepted';
  exception when check_violation then raise notice 'bad bot street rejected: OK';
  end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'B sees A bot rows (0): ' || count(*) from public.bot_decisions;
reset role;
set local role anon;
do $$ begin
  perform 1 from public.bot_decisions;
  raise exception 'FAIL: anon can read bot decisions';
exception when insufficient_privilege then raise notice 'anon has no bot access: OK';
end $$;
rollback;
SQL
# T-8b: hand_decisions — own rows only, importing again replaces, checks, retention, no anon access.
psql -v ON_ERROR_STOP=1 -d $DB -At <<'SQL'
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.hand_decisions (hand_no, seq, played_at, src, kind, band, hand, action, best, grade, ev_loss_bb, model, spot)
  select 'h' || i, 0, now() - i * interval '1 minute', 'preflop', 'rfi', '25–30bb', 'AJo', 'fold', 'raise', 'mistake', 0.5, 'chip', '{}' from generate_series(1, 5100) i;
select 'A hand rows after the trim (5000): ' || count(*) || ', the oldest went: ' || (not exists (select 1 from public.hand_decisions where hand_no = 'h5001')) from public.hand_decisions;
insert into public.hand_decisions (hand_no, seq, src, kind, band, hand, action, best, grade, ev_loss_bb, model, spot)
  values ('h1', 0, 'preflop', 'rfi', '25–30bb', 'AJo', 'fold', 'raise', 'blunder', 1, 'icm', '{}')
  on conflict (user_id, hand_no, seq) do update set grade = excluded.grade, model = excluded.model;
select 'imported again (1|blunder|icm): ' || count(*) || '|' || min(grade) || '|' || min(model) from public.hand_decisions where hand_no = 'h1';
do $$ begin
  begin
    insert into public.hand_decisions (user_id, hand_no, seq, src, kind, band, hand, action, best, grade, ev_loss_bb, model, spot)
      values ('00000000-0000-0000-0000-00000000000b', 'x', 0, 'preflop', 'rfi', 'b', 'AA', 'fold', 'raise', 'blunder', 1, 'chip', '{}');
    raise exception 'FAIL: A wrote B row';
  exception when insufficient_privilege then raise notice 'A cannot write B hand row: OK';
  end;
  begin
    insert into public.hand_decisions (hand_no, seq, src, kind, band, hand, action, best, grade, ev_loss_bb, model, spot)
      values ('x', 0, 'preflop', 'rfi', 'b', 'AA', 'check', 'raise', 'blunder', 1, 'chip', '{}');
    raise exception 'FAIL: bad action accepted';
  exception when check_violation then raise notice 'bad hand action rejected: OK';
  end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select 'B sees A hand rows (0): ' || count(*) from public.hand_decisions;
with d as (delete from public.hand_decisions returning 1) select 'B deletes A hand rows (0): ' || count(*) from d;
reset role;
set local role anon;
do $$ begin
  perform 1 from public.hand_decisions;
  raise exception 'FAIL: anon can read hand decisions';
exception when insufficient_privilege then raise notice 'anon has no hand access: OK';
end $$;
rollback;
SQL
psql -q -d postgres -c "drop database $DB"
