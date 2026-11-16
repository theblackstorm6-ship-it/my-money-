begin;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111');
create or replace function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select public.post_transaction(gen_random_uuid(),'opening',100000,null,null,'','Cash','cash') as t \gset
select destination_id as cash from public.transactions where id=:'t' \gset
select public.plan_command('00000000-0000-4000-8000-000000000001','create','{"title":"Envelope","month":"2026-01-01","due_date":"2026-01-31","kind":"requirement","mode":"funded","amount_minor":10000,"recurring":true}') ->> 'id' as plan \gset
select public.plan_command(gen_random_uuid(),'fund',jsonb_build_object('id',:'plan','amount_minor',8000));
select pg_temp.assert_true((select count(*)=1 from public.transactions),'funding does not recognize expense');
select public.plan_command('00000000-0000-4000-8000-000000000002','spend',jsonb_build_object('id',:'plan','amount_minor',3000,'account_id',:'cash'));
select public.plan_command('00000000-0000-4000-8000-000000000002','spend',jsonb_build_object('id',:'plan','amount_minor',3000,'account_id',:'cash'));
select pg_temp.assert_true((select paid_minor='3000' and reserved_minor='5000' and remaining_minor='7000' from public.plan_balances where id=:'plan'),'partial expense consumes funded reserve once');
select pg_temp.assert_true((select balance_minor='97000' from public.account_balances where id=:'cash'),'expense reconciles cash');
select public.plan_command(gen_random_uuid(),'rollover','{"month":"2026-02-01"}');
select public.plan_command(gen_random_uuid(),'rollover','{"month":"2026-02-01"}');
select pg_temp.assert_true((select count(*)=1 and min(amount_minor)=15000 from public.plan_items where month='2026-02-01'),'rollover is duplicate-safe and carries surplus');
select pg_temp.assert_true((select sum(reserved_minor::numeric)=5000 from public.plan_balances),'rollover preserves total reserve');
select public.plan_command(gen_random_uuid(),'create','{"title":"Bill","month":"2026-01-01","due_date":"2026-01-05","kind":"requirement","mode":"direct","amount_minor":1000,"recurring":true}');
select public.plan_command(gen_random_uuid(),'rollover','{"month":"2026-02-01"}');
select pg_temp.assert_true((select count(*)=2 from public.plan_items where title='Bill' and not closed),'unpaid prior direct obligation stays overdue without payment duplication');
select public.plan_command(gen_random_uuid(),'create','{"title":"Tracked purchase","month":"2026-01-01","due_date":"2026-01-20","kind":"purchase","mode":"tracked","amount_minor":2000,"priority":1}') ->> 'id' as tracked \gset
select public.plan_command(gen_random_uuid(),'spend',jsonb_build_object('id',:'tracked','amount_minor',500,'account_id',:'cash'));
select pg_temp.assert_true((select remaining_minor='1500' and priority=1 from public.plan_balances where id=:'tracked'),'tracked purchase priority and partial spend');
do $$declare failed boolean:=false;begin
 begin perform public.plan_command(gen_random_uuid(),'fund',jsonb_build_object('id',(select id from public.plan_items where month='2026-02-01' and mode='funded'),'amount_minor',999999));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'overfunding rejected');
end$$;
select public.plan_command(gen_random_uuid(),'rollover','{"month":"2026-03-01"}');
select pg_temp.assert_true((select amount_minor=15000 from public.plan_items where month='2026-03-01' and mode='funded'),'recurrence base does not compound carried surplus');
select public.plan_command(gen_random_uuid(),'create','{"title":"Expected salary","month":"2026-03-01","due_date":"2026-03-05","kind":"income","mode":"direct","amount_minor":10000}') ->> 'id' as income_plan \gset
select public.plan_command(gen_random_uuid(),'receive',jsonb_build_object('id',:'income_plan','amount_minor',500,'account_id',:'cash'));
select pg_temp.assert_true((select paid_minor='500' and remaining_minor='9500' from public.plan_balances where id=:'income_plan'),'expected income records partial actual receipt');
select id as carried_plan from public.plan_items where month='2026-03-01' and mode='funded' \gset
select public.plan_command(gen_random_uuid(),'release',jsonb_build_object('id',:'carried_plan','amount_minor',1000));
select pg_temp.assert_true((select sum(reserved_minor::numeric)=4000 from public.plan_balances where mode='funded'),'fund release frees reserve without expense');
set constraints all immediate;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select pg_temp.assert_true((select count(*)=0 from public.plan_items) and (select count(*)=0 from public.plan_events),'planner RLS isolates users');
do $$declare failed boolean:=false;begin
 begin perform public.plan_command(gen_random_uuid(),'rollover','{"month":"2026-03-01"}');exception when insufficient_privilege then failed:=true;end;
 perform pg_temp.assert_true(failed,'unauthorized planner mutation denied');
end$$;
rollback;
