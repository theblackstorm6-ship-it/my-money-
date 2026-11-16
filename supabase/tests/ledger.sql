-- Run against a disposable migrated Supabase database. Everything rolls back.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111');
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select public.post_transaction('00000000-0000-4000-8000-000000000001','opening',10000,null,null,'','Cash','cash') as opening \gset
select destination_id as cash from public.transactions where id=:'opening' \gset
select public.post_transaction('00000000-0000-4000-8000-000000000002','opening',0,null,null,'','Bank','bank') as bank_opening \gset
select destination_id as bank from public.transactions where id=:'bank_opening' \gset
select pg_temp.assert_true((select balance_minor::numeric=10000 from public.account_balances where id=:'cash'),'opening reconciles');
select public.post_transaction('00000000-0000-4000-8000-000000000003','income',2500,null,:'cash','Salary');
select pg_temp.assert_true((select balance_minor::numeric=12500 from public.account_balances where id=:'cash'),'income increases account');
select public.post_transaction('00000000-0000-4000-8000-000000000004','expense',1200,:'cash',null,'Food');
select pg_temp.assert_true((select balance_minor::numeric=11300 from public.account_balances where id=:'cash'),'expense decreases account');
select public.post_transaction('00000000-0000-4000-8000-000000000005','transfer',3000,:'cash',:'bank','Move');
select pg_temp.assert_true((select balance_minor::numeric=8300 from public.account_balances where id=:'cash') and (select balance_minor::numeric=3000 from public.account_balances where id=:'bank'),'transfer reconciles both accounts');
select pg_temp.assert_true((select sum(balance_minor::numeric)=11300 from public.account_balances),'transfer preserves total cash assets');
select public.post_transaction('00000000-0000-4000-8000-000000000005','transfer',3000,:'cash',:'bank','Move');
select pg_temp.assert_true((select count(*)=5 from public.transactions),'retry does not duplicate transaction');
select public.post_transaction('00000000-0000-4000-8000-000000000006','opening',5000,null,null,'','Card','credit_card') as card_opening \gset
select destination_id as card from public.transactions where id=:'card_opening' \gset
select pg_temp.assert_true((select balance_minor::numeric=-5000 from public.account_balances where id=:'card'),'credit opening is a liability');
select public.post_transaction('00000000-0000-4000-8000-000000000007','expense',1000,:'card',null,'Card purchase');
select pg_temp.assert_true((select balance_minor::numeric=-6000 from public.account_balances where id=:'card'),'card purchase increases liability');
select public.post_transaction('00000000-0000-4000-8000-000000000008','transfer',2000,:'bank',:'card','Card payment');
select pg_temp.assert_true((select balance_minor::numeric=-4000 from public.account_balances where id=:'card'),'card repayment reduces liability');
select pg_temp.assert_true(not exists(select transaction_id from public.ledger_entries group by transaction_id having sum(amount_minor)<>0 or count(*)<>2),'all journals balance');
set constraints all immediate;
-- Catch errors inside subtransactions so a false success also fails the suite.
do $$declare failed boolean:=false;n bigint;begin
 select count(*) into n from public.transactions;
 begin perform public.post_transaction('00000000-0000-4000-8000-000000000009','opening',100,null,null,repeat('x',241),'Invalid','cash');exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed and (select count(*)=n from public.transactions) and not exists(select 1 from public.accounts where name='Invalid'),'failed mutation leaves no partial data');
 failed:=false;
 begin perform public.post_transaction('00000000-0000-4000-8000-000000000005','income',1);exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'idempotency mismatch rejected');
 failed:=false;
 begin update public.ledger_entries set amount_minor=1;exception when insufficient_privilege then failed:=true;end;
 perform pg_temp.assert_true(failed,'direct ledger writes forbidden');
end$$;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select pg_temp.assert_true((select count(*)=0 from public.accounts) and (select count(*)=0 from public.transactions) and (select count(*)=0 from public.ledger_entries) and (select count(*)=0 from public.account_balances),'unapproved signup cannot read records');
do $$declare failed boolean:=false;begin
 begin perform public.post_transaction(gen_random_uuid(),'opening',0,null,null,'','Intruder','cash');exception when insufficient_privilege then failed:=true;end;
 perform pg_temp.assert_true(failed,'unapproved signup cannot mutate');
end$$;
reset role;
-- Even another approved owner cannot read another user's records.
insert into public.authorized_users values('22222222-2222-4222-8222-222222222222');
set local role authenticated;
select pg_temp.assert_true((select count(*)=0 from public.accounts) and (select count(*)=0 from public.transactions),'RLS separates approved users');
select set_config('test.foreign_account', :'cash', true);
do $$declare failed boolean:=false;begin
 begin perform public.post_transaction(gen_random_uuid(),'income',1,null,current_setting('test.foreign_account')::uuid,'Foreign target');exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'approved user cannot post to another owner account');
end$$;
reset role;
set local role anon;
do $$declare failed boolean:=false;begin
 begin perform * from public.accounts;exception when insufficient_privilege then failed:=true;end;
 perform pg_temp.assert_true(failed,'anonymous read denied');
 failed:=false;
 begin perform public.post_transaction(gen_random_uuid(),'opening',0,null,null,'','Anonymous','cash');exception when insufficient_privilege then failed:=true;end;
 perform pg_temp.assert_true(failed,'anonymous mutation denied');
end$$;
reset role;
-- Inject an entry failure after account and transaction inserts to prove full RPC atomicity.
create function pg_temp.reject_test_entry() returns trigger language plpgsql as $$begin
 if exists(select 1 from public.transactions where id=new.transaction_id and description='Injected failure') then raise exception 'Injected failure';end if;return new;
end$$;
create trigger test_entry_failure before insert on public.ledger_entries for each row execute function pg_temp.reject_test_entry();
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$declare failed boolean:=false;n bigint;e bigint;a bigint;begin
 select count(*) into n from public.transactions;select count(*) into e from public.ledger_entries;select count(*) into a from public.accounts;
 begin perform public.post_transaction('00000000-0000-4000-8000-000000000099','opening',100,null,null,'Injected failure','Atomic failure','bank');exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed and (select count(*)=n from public.transactions) and (select count(*)=e from public.ledger_entries) and (select count(*)=a from public.accounts),'entry failure rolls back account, journal and entries');
end$$;
reset role;
drop trigger test_entry_failure on public.ledger_entries;
-- Backend constraints reject a partial journal and roll it back.
do $$declare failed boolean:=false;tid uuid:=gen_random_uuid();begin
 begin
  insert into public.transactions(id,user_id,idempotency_key,request,kind,amount_minor) values(tid,'11111111-1111-4111-8111-111111111111',gen_random_uuid(),'{}','income',1);
  set constraints all immediate;
 exception when check_violation then failed:=true;
 end;
 perform pg_temp.assert_true(failed and not exists(select 1 from public.transactions where id=tid),'incomplete journal rejected and rolled back');
end$$;
rollback;
