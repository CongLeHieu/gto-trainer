\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role;
create schema auth; grant usage on schema auth, public to authenticated, anon;
create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
\i /home/user/gto-trainer/supabase/schema.sql
\i /home/user/gto-trainer/supabase/schema.sql
\set ON_ERROR_STOP 0
set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';
insert into hand_decisions(hand_no,seq,played_at,src,kind,band,hand,action,best,grade,ev_loss_bb,model,spot) select g::text,0,now()-g*interval '1 min','preflop','rfi','x','AA','fold','fold','best',0,'chip','{}' from generate_series(1,5003) g;
select 'u1 after trim', count(*) from hand_decisions;
insert into hand_decisions(user_id,hand_no,seq,src,kind,band,hand,action,best,grade,ev_loss_bb,model,spot) values (auth.uid(),'1',0,'preflop','rfi','x','AA','fold','fold','best',1,'icm','{}') on conflict(user_id,hand_no,seq) do update set ev_loss_bb=excluded.ev_loss_bb, model=excluded.model;
select 'upsert', ev_loss_bb, model from hand_decisions where hand_no='1';
insert into bot_decisions(hand_id,street,facing,bot,hand,action,best,grade,ev_loss_bb,pot_bb,spot) select gen_random_uuid(),'flop',true,'gto','AA','fold','fold','best',0,1,'{}' from generate_series(1,60);
\echo forged, expect errors
insert into bot_decisions(user_id,hand_id,street,facing,bot,hand,action,best,grade,ev_loss_bb,pot_bb,spot) values('00000000-0000-0000-0000-000000000002',gen_random_uuid(),'flop',true,'gto','AA','fold','fold','best',0,1,'{}');
update bot_decisions set pot_bb=2;
update hand_decisions set user_id='00000000-0000-0000-0000-000000000002' where hand_no='1';
set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002';
select 'u2 sees', (select count(*) from hand_decisions), (select count(*) from bot_decisions);
delete from hand_decisions; delete from bot_decisions;
set role anon; select count(*) from hand_decisions; select count(*) from bot_decisions;
reset role; select 'left', (select count(*) from hand_decisions), (select count(*) from bot_decisions);
