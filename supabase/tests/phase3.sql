begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select public.post_transaction(gen_random_uuid(),'opening',100000,null,null,'','Cash','cash') as t \gset
select destination_id as cash from public.transactions where id=:'t' \gset
select public.obligation_command(gen_random_uuid(),'create',jsonb_build_object('title','Loan','kind','debt','amount_minor',10000,'periods',2,'start_date','2026-01-31','account_id',:'cash')) ->> 'id' as debt \gset
select pg_temp.assert_true((select balance_minor='110000' from public.account_balances where id=:'cash'),'borrowing increases cash without income');
select id as schedule from public.payment_schedules where obligation_id=:'debt' and sequence=1 \gset
select public.obligation_command('00000000-0000-4000-8000-000000000002','settle',jsonb_build_object('schedule_id',:'schedule','amount_minor',2000,'account_id',:'cash'));
select public.obligation_command('00000000-0000-4000-8000-000000000002','settle',jsonb_build_object('schedule_id',:'schedule','amount_minor',2000,'account_id',:'cash'));
select pg_temp.assert_true((select outstanding_minor='8000' from public.obligation_balances where id=:'debt'),'partial loan repayment idempotent');
select public.obligation_command(gen_random_uuid(),'create',jsonb_build_object('title','Receivable','kind','receivable','amount_minor',3000,'periods',1,'start_date','2026-01-31','account_id',:'cash')) ->> 'id' as receivable \gset
select id as collect from public.payment_schedules where obligation_id=:'receivable' \gset
select public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',:'collect','amount_minor',1000,'account_id',:'cash'));
select pg_temp.assert_true((select outstanding_minor='2000' from public.obligation_balances where id=:'receivable'),'receivable collection reduces asset without income');
select public.obligation_command(gen_random_uuid(),'create','{"title":"Phone","kind":"installment","amount_minor":10001,"periods":3,"start_date":"2026-01-31"}') ->> 'id' as installment \gset
select pg_temp.assert_true((select sum(amount_minor)=10001 and min(due_date)='2026-01-31' and max(due_date)='2026-03-31' from public.payment_schedules where obligation_id=:'installment'),'installment schedule conserves minor units and month-end dates');
select id as installment_schedule from public.payment_schedules where obligation_id=:'installment' and sequence=1 \gset
select public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',:'installment_schedule','amount_minor',3333,'account_id',:'cash'));
select pg_temp.assert_true((select sum(e.amount_minor)=10001 from public.ledger_entries e join public.accounts a on a.id=e.account_id where a.kind='expense'),'installment recognized as expense once, repayments excluded');
select public.obligation_command(gen_random_uuid(),'create','{"title":"Association","kind":"association","amount_minor":3000,"periods":3,"payout_period":2,"start_date":"2026-01-31"}') ->> 'id' as association \gset
select id as association_pay from public.payment_schedules where obligation_id=:'association' and direction='pay' and sequence=1 \gset
select id as association_receive from public.payment_schedules where obligation_id=:'association' and direction='receive' \gset
select public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',:'association_pay','amount_minor',1000,'account_id',:'cash'));
select public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',:'association_receive','amount_minor',3000,'account_id',:'cash'));
select pg_temp.assert_true((select balance_minor='-2000' from public.obligation_balances where id=:'association'),'early association payout records remaining contribution liability');
select public.post_transaction(gen_random_uuid(),'opening',0,null,null,'','Card','credit_card') as card_t \gset
select destination_id as card from public.transactions where id=:'card_t' \gset
select public.post_transaction(gen_random_uuid(),'expense',2000,:'card',null,'Card purchase');
select public.obligation_command(gen_random_uuid(),'repay_card',jsonb_build_object('card_id',:'card','account_id',:'cash','amount_minor',500));
select pg_temp.assert_true((select balance_minor='-1500' from public.account_balances where id=:'card'),'card repayment reduces liability');
select pg_temp.assert_true((select sum(e.amount_minor)=12001 from public.ledger_entries e join public.accounts a on a.id=e.account_id where a.kind='expense'),'principal, association and card repayment do not double count expenses');
select public.obligation_command(gen_random_uuid(),'statement',jsonb_build_object('card_id',:'card','start_date',(now() at time zone 'Africa/Cairo')::date,'end_date',(now() at time zone 'Africa/Cairo')::date,'due_date',(now() at time zone 'Africa/Cairo')::date+20));
select pg_temp.assert_true((select closing_minor='1500' from public.card_statements),'statement captures ledger closing liability');
select public.obligation_command(gen_random_uuid(),'repay_card',jsonb_build_object('card_id',:'card','account_id',:'cash','amount_minor',500));
select pg_temp.assert_true((select remaining_minor='1000' from public.statement_balances),'same-day subsequent repayment reduces statement without counting earlier repayment twice');
do $$declare failed boolean:=false;n bigint;begin
 select count(*) into n from public.transactions;
 begin perform public.obligation_command(gen_random_uuid(),'create','{"title":"Invalid","kind":"association","amount_minor":100,"periods":2,"payout_period":3,"start_date":"2026-01-01"}');exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed and not exists(select 1 from public.obligations where title='Invalid') and (select count(*)=n from public.transactions),'invalid schedule rolls back origination');
end$$;
do $$declare before_cash text;begin
 select balance_minor into before_cash from public.account_balances where name='Cash';
 perform public.obligation_command(gen_random_uuid(),'create','{"title":"Existing debt","kind":"debt","amount_minor":7777,"periods":1,"existing":true,"start_date":"2026-01-01"}');
 perform pg_temp.assert_true((select balance_minor=before_cash from public.account_balances where name='Cash'),'existing principal does not fabricate a cash advance');
end$$;
set constraints all immediate;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select pg_temp.assert_true((select count(*)=0 from public.obligations) and (select count(*)=0 from public.payment_schedules),'obligation RLS');
do $$declare failed boolean:=false;begin begin perform public.obligation_command(gen_random_uuid(),'create','{}');exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'unauthorized obligation mutation denied');end$$;
rollback;
