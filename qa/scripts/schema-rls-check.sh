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
psql -q -v ON_ERROR_STOP=1 -d $DB -f "$SCHEMA"   # idempotent: second run must succeed
echo "schema applied twice: OK"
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
psql -q -d postgres -c "drop database $DB"
