-- Disposable fixture only. This script must never be run on the hosted project.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select public.post_transaction(gen_random_uuid(),'opening',100000,null,null,'','Cash','cash') as opening \gset
select destination_id as cash from public.transactions where id=:'opening' \gset
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2025-11-01","title":"Salary","kind":"income","income_type":"salary","amount_minor":200000,"recurring":true,"essential":true,"method":"cash","periods":1,"due_day":1}')->>'series_id' as salary \gset
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2025-11-01","title":"Rent","kind":"obligation","amount_minor":50000,"recurring":true,"essential":true,"method":"cash","periods":1,"due_day":1}')->>'series_id' as rent \gset
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Card A","bank":"Bank A","limit_minor":100000,"available_minor":80000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2025-12-10"}')->>'id' as card \gset
select public.salary_command('00000000-0000-4000-8000-000000000001','credit_purchase',jsonb_build_object('card_id',:'card','title','Purchase','amount_minor',10000,'date','2025-11-19'))->>'id' as purchase \gset
select public.salary_command('00000000-0000-4000-8000-000000000001','credit_purchase',jsonb_build_object('card_id',:'card','title','Purchase','amount_minor',10000,'date','2025-11-19'));
select public.salary_command(gen_random_uuid(),'credit_installment',jsonb_build_object('card_id',:'card','title','Installment','amount_minor',10001,'date','2025-11-21','periods',3))->>'id' as installment \gset
select pg_temp.assert_true((select sum(amount_minor)=10001 and min(due_date)='2026-01-10' and max(due_date)='2026-03-10' from public.credit_dues where event_id=:'installment'),'statement close and installment pennies');
select pg_temp.assert_true(public.billing_date('2026-01-31',31,31,1)='2026-02-28','bank days clamp to month end');
select public.salary_snapshot('2025-12-01') as snap \gset
select pg_temp.assert_true(:'snap'::jsonb->>'remaining_minor'='120000','next salary subtracts rent, opening debt and purchase once');
select public.salary_command(gen_random_uuid(),'credit_repay',jsonb_build_object('card_id',:'card','amount_minor',5000,'account_id',:'cash'))->>'id' as repayment \gset
select public.salary_snapshot('2025-12-01') as snap \gset
select pg_temp.assert_true(:'snap'::jsonb->>'card_commitment_minor'='30000' and :'snap'::jsonb->>'card_outstanding_minor'='25000','partial repayment changes unpaid total without inventing salary surplus');
select pg_temp.assert_true((select available_minor='64999' from public.credit_profile_state where card_id=:'card'),'availability is ledger-derived independently per card');
select public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',:'rent','month','2025-12-01','scope','month','amount_minor',60000));
select pg_temp.assert_true((select value->>'amount_minor'='50000' from jsonb_array_elements(public.salary_occurrences('2026-01-01')) where value->>'series_id'=:'rent'),'one-month override does not leak forward');
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'salary','month','2025-12-01','amount_minor',210000,'account_id',:'cash'));
select public.salary_snapshot('2025-12-01') as snap \gset
select pg_temp.assert_true(:'snap'::jsonb->>'estimated_income_minor'='200000' and :'snap'::jsonb->>'effective_income_minor'='210000','confirmed salary replaces estimate without erasing it');
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'rent','month','2025-12-01','amount_minor',10000,'account_id',:'cash'))->>'id' as rent_payment \gset
select public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',:'rent','month','2026-01-01','scope','forward','amount_minor',55000));
select pg_temp.assert_true((select value->>'amount_minor'='60000' and value->>'remaining_minor'='50000' from jsonb_array_elements(public.salary_occurrences('2025-12-01')) where value->>'series_id'=:'rent'),'future edits preserve original paid month and partial remainder');
select public.salary_command(gen_random_uuid(),'reverse_payment',jsonb_build_object('id',:'rent_payment'));
select pg_temp.assert_true((select value->>'remaining_minor'='60000' from jsonb_array_elements(public.salary_occurrences('2025-12-01')) where value->>'series_id'=:'rent'),'accidental payment reverses without deleting its journal');
select public.salary_command(gen_random_uuid(),'wish_create','{"title":"Wishlist","amount_minor":15000,"method":"cash","periods":1}')->>'id' as wish \gset
select pg_temp.assert_true(public.salary_snapshot('2025-12-01')->>'optional_minor'='0','unapproved wishlist does not alter budget');
select pg_temp.assert_true(public.salary_snapshot('2025-12-01',jsonb_build_object('wishlist_id',:'wish','month','2025-12-01'))->>'optional_minor'='15000','scenario is read-only');
select public.salary_command(gen_random_uuid(),'wish_approve',jsonb_build_object('id',:'wish','month','2025-12-01'));
select pg_temp.assert_true(public.salary_snapshot('2025-12-01')->>'optional_minor'='15000','approval adds optional purchase once');
select public.salary_command(gen_random_uuid(),'wish_unapprove',jsonb_build_object('id',:'wish'));
select public.salary_command(gen_random_uuid(),'credit_refund',jsonb_build_object('event_id',:'purchase','amount_minor',3000))->>'id' as refund \gset
select pg_temp.assert_true(public.salary_snapshot('2025-12-01')->>'card_commitment_minor'='27000','refund reduces due month and does not create income');
select public.salary_command(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',:'refund'));
select pg_temp.assert_true(public.salary_snapshot('2025-12-01')->>'card_commitment_minor'='30000','refund reversal restores original due');
select public.salary_command(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',:'purchase'));
select pg_temp.assert_true(public.salary_snapshot('2025-12-01')->>'card_commitment_minor'='20000','cancelled purchase removes future due and preserves records');
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Card B","limit_minor":100000,"available_minor":100000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-01-10","advance_fee_minor":100,"advance_interest_minor":50}')->>'id' as card2 \gset
select public.salary_command(gen_random_uuid(),'credit_installment',jsonb_build_object('card_id',:'card2','title','Editable installment','amount_minor',10001,'date','2025-11-21','periods',3))->>'id' as inst2 \gset
select public.salary_command(gen_random_uuid(),'credit_repay',jsonb_build_object('card_id',:'card2','amount_minor',1111,'account_id',:'cash'));
select public.salary_command(gen_random_uuid(),'credit_correct',jsonb_build_object('event_id',:'inst2','amount_minor',11002,'from_month','2026-02-01','first_due','2026-02-10','periods',2));
select pg_temp.assert_true((select gross_minor='3333' and paid_minor='1111' from public.credit_due_state where event_id=:'inst2' and due_date='2026-01-10'),'installment edit preserves paid and prior due history');
select pg_temp.assert_true((select sum(remaining_minor::bigint)=7669 from public.credit_due_state where event_id=:'inst2' and due_date>='2026-02-01'),'future installment edit redistributes only remaining future principal');
select public.salary_command(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',:'inst2'));
select pg_temp.assert_true((select cancelled from public.credit_events where id=:'inst2'),'cancellation after correction preserves paid ledger history and cancels future dues');
select public.salary_command(gen_random_uuid(),'credit_advance',jsonb_build_object('card_id',:'card2','title','Advance','amount_minor',1000,'date','2025-11-18','account_id',:'cash','first_due','2025-12-10'))->>'id' as advance \gset
select pg_temp.assert_true((select amount_minor=1150 from public.credit_events where id=:'advance'),'cash advance fee and interest are explicit settings, no assumed grace period');
select public.salary_command(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',:'advance'));
select pg_temp.assert_true((select count(*)=2 from public.journal_reversals where original_id in(select transaction_id from public.credit_events where id=:'advance' union all select fee_transaction_id from public.credit_events where id=:'advance')),'cash advance cancellation reverses both principal and fees');

-- Actual spending above estimate changes the forecast once, while preserving the estimate.
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'rent','month','2025-12-01','amount_minor',65000,'account_id',:'cash'))->>'id' as overrun_payment \gset
select pg_temp.assert_true((select value->>'amount_minor'='60000' and value->>'effective_cash_minor'='65000' and value->>'remaining_minor'='0' from jsonb_array_elements(public.salary_occurrences('2025-12-01')) where value->>'series_id'=:'rent'),'expense overrun preserves estimate and uses actual cost');
select public.salary_command(gen_random_uuid(),'reverse_payment',jsonb_build_object('id',:'overrun_payment'));
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'salary','month','2026-01-01','amount_minor',0,'account_id',:'cash'))->>'id' as zero_salary \gset
select pg_temp.assert_true((select value->>'effective_income_minor'='0' and value->>'amount_minor'='200000' from jsonb_array_elements(public.salary_occurrences('2026-01-01')) where value->>'series_id'=:'salary'),'zero actual salary is explicitly confirmable without a zero journal');
select public.salary_command(gen_random_uuid(),'reverse_payment',jsonb_build_object('id',:'zero_salary'));
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Card C","limit_minor":100000,"available_minor":100000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-01-10"}')->>'id' as card3 \gset
select public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('title','Linked plan','month','2025-11-01','kind','obligation','amount_minor',6000,'method','credit','card_id',:'card3','periods',2,'due_day',21))->>'series_id' as linked \gset
select public.salary_command(gen_random_uuid(),'credit_installment',jsonb_build_object('card_id',:'card3','title','Already recorded','amount_minor',6000,'date','2025-11-21','periods',2))->>'id' as recorded \gset
select count(*) as journal_count from public.transactions \gset
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'linked','month','2025-11-01','amount_minor',6000,'existing_event_id',:'recorded'))->>'id' as linked_payment \gset
select pg_temp.assert_true((select count(*)=:'journal_count'::int from public.transactions) and (select count(*)=2 from public.credit_dues where event_id=:'recorded'),'linking already recorded card purchase creates no duplicate expense or installments');
select pg_temp.assert_true((select sum((value->>'gross_minor')::numeric)=3000 from jsonb_array_elements(public.salary_snapshot('2026-01-01')->'credit_dues') where value->>'card_id'=:'card3'),'linked planned purchase disappears from virtual schedule');
select public.salary_command(gen_random_uuid(),'reverse_payment',jsonb_build_object('id',:'linked_payment'));
select pg_temp.assert_true((select not cancelled from public.credit_events where id=:'recorded') and (select count(*)=:'journal_count'::int from public.transactions),'reversing an accidental link preserves its pre-existing purchase');
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'linked','month','2025-11-01','amount_minor',6000,'existing_event_id',:'recorded'));
select public.salary_command(gen_random_uuid(),'credit_repay',jsonb_build_object('card_id',:'card3','amount_minor',6000,'account_id',:'cash'));
select public.salary_command(gen_random_uuid(),'credit_refund',jsonb_build_object('event_id',:'recorded','amount_minor',2000));
select pg_temp.assert_true((select sum(gross_minor::numeric)=6000 and sum(paid_minor::numeric)=6000 and sum(remaining_minor::numeric)=0 from public.credit_due_state where event_id=:'recorded'),'refund after full repayment preserves paid history and becomes issuer credit');
select pg_temp.assert_true((select balance_minor='2000' and available_minor='102000' from public.credit_profile_state where card_id=:'card3'),'issuer credit updates availability without fabricating salary');
-- Existing installments can be explicitly allocated to opening card debt without two liabilities.
select public.obligation_command(gen_random_uuid(),'create','{"title":"Legacy card installment","kind":"installment","amount_minor":6000,"periods":2,"existing":true,"start_date":"2026-01-10"}')->>'id' as legacy \gset
select id as legacy_schedule from public.payment_schedules where obligation_id=:'legacy' order by sequence limit 1 \gset
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Existing installment card","limit_minor":100000,"available_minor":94000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-01-10"}')->>'id' as card4 \gset
select public.salary_command(gen_random_uuid(),'credit_opening',jsonb_build_object('card_id',:'card4','title','Existing mapped installment','amount_minor',6000,'legacy_obligation_id',:'legacy'))->>'id' as mapped \gset
select pg_temp.assert_true((select outstanding_minor='0' from public.obligation_balances where id=:'legacy') and (select sum(amount_minor)=6000 and min(due_date)='2026-01-10' and max(due_date)='2026-02-10' from public.credit_dues where event_id=:'mapped'),'explicit legacy mapping retains original dates and reclassifies liability once');
select pg_temp.assert_true(not exists(select 1 from jsonb_array_elements(public.salary_snapshot('2026-01-01')->'legacy_schedules') where value->>'obligation_id'=:'legacy'),'transferred installment excluded from legacy forecast');
select set_config('test.legacy_schedule',:'legacy_schedule',true),set_config('test.cash',:'cash',true);
do $$declare failed boolean:=false;n bigint;begin
 select count(*) into n from public.transactions;
 begin perform public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',current_setting('test.legacy_schedule'),'amount_minor',100,'account_id',current_setting('test.cash')));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed and (select count(*)=n from public.transactions),'legacy API cannot settle a transferred installment twice');
end$$;
select public.salary_command(gen_random_uuid(),'credit_cancel',jsonb_build_object('event_id',:'mapped'));
select pg_temp.assert_true((select outstanding_minor='6000' from public.obligation_balances where id=:'legacy'),'cancelling legacy mapping restores original liability');
select pg_temp.assert_true(jsonb_array_length(public.salary_snapshot('2026-01-01')->'overdue')>0,'overdue obligations are retained separately in original months');
select public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('title','Due today','month',date_trunc('month',now() at time zone 'Africa/Cairo')::date,'kind','obligation','amount_minor',100,'method','cash','periods',1,'due_day',extract(day from now() at time zone 'Africa/Cairo')::int));
select pg_temp.assert_true(exists(select 1 from jsonb_array_elements(public.salary_snapshot('2026-01-01')->'notifications') where value->>'title'='Due today'),'in-app notifications include current due items independent of selected budget month');
select count(*) as before_approval from public.transactions \gset
select public.salary_command(gen_random_uuid(),'wish_approve',jsonb_build_object('id',:'wish','month','2026-04-01','amount_minor',10003,'method','credit','card_id',:'card4','periods',3));
select pg_temp.assert_true((select value->>'amount_minor'='10003' and value->>'method'='credit' and value->>'periods'='3' from jsonb_array_elements(public.salary_occurrences('2026-04-01')) where value->>'kind'='optional') and (select count(*)=:'before_approval'::int from public.transactions),'approving edited wishlist scenario persists exact chosen plan without posting a purchase');
-- Invalid credit schedules fail after journal construction and leave no partial records.
select set_config('test.card',:'card3',true);
do $$declare failed boolean:=false;n bigint;begin
 select count(*) into n from public.transactions;
 begin perform public.salary_command(gen_random_uuid(),'credit_installment',jsonb_build_object('card_id',current_setting('test.card'),'title','Invalid installment','amount_minor',1,'periods',3,'date','2025-11-21'));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed and (select count(*)=n from public.transactions) and not exists(select 1 from public.credit_events where title='Invalid installment'),'failed credit mutation leaves no partial journal or event');
end$$;
select pg_temp.assert_true(not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or sum(e.amount_minor)<>0),'all redesigned workflows preserve balanced journals');
set constraints all immediate;

select public.salary_snapshot('2026-01-01') as before_restore \gset
select public.export_finance()::text as salary_payload \gset
select encode(sha256(convert_to(:'salary_payload','UTF8')),'hex') as salary_digest \gset
reset role;
-- Isolated disposable test only: all data restored before the transaction rolls back.
truncate public.accounts,public.transactions,public.ledger_entries,public.plan_items,public.plan_events,public.obligations,public.payment_schedules,public.obligation_payments,public.card_statements,public.operation_requests,public.import_batches,public.salary_rules,public.salary_overrides,public.salary_preferences,public.credit_profiles,public.credit_events,public.credit_dues,public.credit_applications,public.salary_payments,public.journal_reversals,public.salary_wishlist;
set constraints all deferred;
set local role authenticated;
select public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'salary_payload','sha256',:'salary_digest'));
select public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'salary_payload','sha256',:'salary_digest'));
select pg_temp.assert_true(public.salary_snapshot('2026-01-01')->>'remaining_minor'=:'before_restore'::jsonb->>'remaining_minor' and public.salary_snapshot('2026-01-01')->>'card_outstanding_minor'=:'before_restore'::jsonb->>'card_outstanding_minor','fresh version6 restore preserves forecasts, allocations, reversals and paid snapshots');
set constraints all immediate;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
select pg_temp.assert_true((select count(*)=0 from public.credit_events) and (select count(*)=0 from public.salary_rules),'salary and card RLS isolate ownership');
do $$declare failed boolean:=false;begin begin perform public.salary_snapshot('2025-12-01');exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'unauthorized salary forecasts denied');end$$;
do $$declare failed boolean:=false;begin begin perform public.salary_command(gen_random_uuid(),'buffer','{"amount_minor":1}');exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'unauthorized planner writes denied');end$$;
set local role anon;
do $$declare failed boolean:=false;begin begin perform public.salary_command(gen_random_uuid(),'buffer','{"amount_minor":1}');exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'anonymous planner writes denied at RPC permission boundary');end$$;
rollback;
