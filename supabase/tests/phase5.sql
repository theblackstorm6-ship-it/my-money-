-- Disposable test database only: the TRUNCATE below simulates a fresh restore target inside a rolled-back fixture.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select public.post_transaction('00000000-0000-4000-8000-000000000001','opening',100000,null,null,'','Cash','cash') as t \gset
select destination_id as cash from public.transactions where id=:'t' \gset
select pg_temp.assert_true(public.resolve_request('00000000-0000-4000-8000-000000000001')->>'status'='confirmed','recovery confirms committed journal');
select pg_temp.assert_true(public.resolve_request('00000000-0000-4000-8000-000000000099')->>'status'='cancelled','recovery cancels uncommitted request durably');
do $$declare failed boolean:=false;begin
 begin perform public.post_transaction('00000000-0000-4000-8000-000000000099','opening',1,null,null,'','Late','cash');exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed and not exists(select 1 from public.accounts where name='Late'),'late cancelled request cannot create financial data');
end$$;
select public.data_command('00000000-0000-4000-8000-000000000002','stage_import','{"source_url":"https://www.notion.so/test","currency":"EGP","rows":[{"source_id":"source-1","title":"Imported requirement","amount_minor":5000,"month":"2026-11-01","due_date":"2026-11-10","kind":"requirement","mode":"tracked","priority":1,"recurring":true,"reviewed":true}]}')->>'id' as batch \gset
select pg_temp.assert_true((select count(*)=0 from public.plan_items),'staging does not import or post financial entries');
select public.data_command(gen_random_uuid(),'apply_import',jsonb_build_object('id',:'batch'));
select public.data_command(gen_random_uuid(),'apply_import',jsonb_build_object('id',:'batch'));
select pg_temp.assert_true((select count(*)=1 from public.plan_items) and (select count(*)=1 from public.transactions),'reviewed import is repeat-safe and does not fabricate expenses');
select public.data_command(gen_random_uuid(),'stage_import','{"source_url":"https://www.notion.so/test","currency":"EGP","rows":[{"source_id":"source-1","title":"Imported requirement","amount_minor":5000,"month":"2026-11-01","due_date":"2026-11-10","kind":"requirement","mode":"tracked","priority":1,"recurring":true,"reviewed":true}]}')->>'id' as batch2 \gset
select public.data_command(gen_random_uuid(),'apply_import',jsonb_build_object('id',:'batch2'));
select pg_temp.assert_true((select count(*)=1 from public.plan_items),'same source in a new batch does not duplicate');
do $$declare failed boolean:=false;begin
 begin perform public.data_command(gen_random_uuid(),'stage_import','{"source_url":"x","currency":"EGP","rows":[{"source_id":"x","reviewed":false}]}');exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'unreviewed import rejected');
end$$;
-- Export and restore nonempty examples of every financial domain, including paid schedules.
select public.obligation_command(gen_random_uuid(),'create','{"title":"Backup debt","kind":"debt","amount_minor":3000,"periods":1,"existing":true,"start_date":"2026-01-01"}')->>'id' as backup_debt \gset
select id as backup_schedule from public.payment_schedules where obligation_id=:'backup_debt' \gset
select public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',:'backup_schedule','amount_minor',1000,'account_id',:'cash'));
select public.obligation_command(gen_random_uuid(),'create','{"title":"Backup receivable","kind":"receivable","amount_minor":3000,"periods":1,"existing":true,"start_date":"2026-01-01"}');
select public.obligation_command(gen_random_uuid(),'create','{"title":"Backup installment","kind":"installment","amount_minor":2000,"periods":2,"existing":true,"start_date":"2026-01-01"}');
select public.obligation_command(gen_random_uuid(),'create','{"title":"Backup association","kind":"association","amount_minor":2000,"periods":2,"payout_period":1,"start_date":"2026-01-01"}');
select public.post_transaction(gen_random_uuid(),'opening',0,null,null,'','Backup card','credit_card') as backup_card_t \gset
select destination_id as backup_card from public.transactions where id=:'backup_card_t' \gset
select public.obligation_command(gen_random_uuid(),'statement',jsonb_build_object('card_id',:'backup_card','start_date',(now() at time zone 'Africa/Cairo')::date,'end_date',(now() at time zone 'Africa/Cairo')::date,'due_date',(now() at time zone 'Africa/Cairo')::date+20));
select public.export_finance()::text as payload \gset
select encode(sha256(convert_to(:'payload','UTF8')),'hex') as digest \gset
select pg_temp.assert_true(:'payload'::jsonb->>'schema_version'='5' and jsonb_array_length(:'payload'::jsonb->'tables'->'ledger_entries')>=12,'backup contains complete versioned financial snapshot');
-- No production path performs a reset; this is only the isolated restore test fixture.
set constraints all immediate;
reset role;
truncate public.accounts,public.transactions,public.ledger_entries,public.plan_items,public.plan_events,public.obligations,public.payment_schedules,public.obligation_payments,public.card_statements,public.operation_requests,public.import_batches;
set constraints all deferred;
set local role authenticated;
select public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'payload','sha256',:'digest'));
select public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'payload','sha256',:'digest'));
select pg_temp.assert_true((select balance_minor='99000' from public.account_balances where id=:'cash') and (select count(*)=1 from public.plan_items),'fresh restore and repeated restore preserve exact balances and plans');
select pg_temp.assert_true((select count(*)=4 from public.obligations) and (select count(*)=1 from public.obligation_payments) and (select count(*)=1 from public.card_statements),'restore preserves all obligation kinds, paid schedules and statements');
select set_config('test.backup',:'payload',true) is not null;
do $$declare failed boolean:=false;n bigint;payload text;checksum text;begin
 select count(*) into n from public.accounts;
 begin perform public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',current_setting('test.backup'),'sha256','bad'));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'tampered checksum rejected');
 payload:=jsonb_set(current_setting('test.backup')::jsonb,'{tables,accounts,0,name}','"Conflicting name"')::text;checksum:=encode(sha256(convert_to(payload,'UTF8')),'hex');failed:=false;
 begin perform public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',payload,'sha256',checksum));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed and (select count(*)=n from public.accounts) and not exists(select 1 from public.accounts where name='Conflicting name'),'conflicting backup cannot overwrite financial data');
 payload:=jsonb_set(current_setting('test.backup')::jsonb,'{tables,accounts,0,user_id}','"22222222-2222-4222-8222-222222222222"')::text;checksum:=encode(sha256(convert_to(payload,'UTF8')),'hex');failed:=false;
 begin perform public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',payload,'sha256',checksum));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'backup cross-owner injection rejected');
end$$;
set constraints all immediate;
set constraints all deferred;
select public.post_transaction(gen_random_uuid(),'opening',0,null,null,'','Credit balance card','credit_card') as card_open \gset
select destination_id as credit_card from public.transactions where id=:'card_open' \gset
select public.post_transaction(gen_random_uuid(),'income',2000,null,:'credit_card','Issuer credit');
select pg_temp.assert_true(public.finance_report(date_trunc('month',now())::date)->>'net_worth_minor'='100000' and public.finance_report(date_trunc('month',now())::date)->>'card_credit_minor'='2000','issuer credit is an asset in net worth without becoming cash');
set constraints all immediate;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$declare failed boolean:=false;begin
 begin perform public.export_finance();exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'unauthorized backup denied');failed:=false;
 begin perform public.resolve_request(gen_random_uuid());exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'unauthorized resolution denied');failed:=false;
 begin perform public.data_command(gen_random_uuid(),'stage_import','{}');exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'unauthorized import mutation denied');
end$$;
select pg_temp.assert_true((select count(*)=0 from public.import_batches),'import RLS');
rollback;
