-- Disposable PostgreSQL fixture only. Never run tests on hosted Supabase.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select id as association from public.obligations where title='Legacy association lifecycle' \gset
select pg_temp.assert_true((select count(*)=1 from jsonb_array_elements(public.salary_snapshot('2026-11-01')->'payments') where value->>'title'='Legacy association lifecycle') and not exists(select 1 from jsonb_array_elements(public.salary_snapshot('2026-11-01')->'legacy_schedules') where value->>'kind'='association'),'legacy association payments are mirrored once and contributions use normal planner records');
select public.salary_command(gen_random_uuid(),'item_stop',jsonb_build_object('series_id',:'association','month','2026-11-01'));
select pg_temp.assert_true((select value->>'effective_cash_minor'='1000' and value->>'remaining_minor'='0' from jsonb_array_elements(public.salary_occurrences('2026-11-01')) where value->>'series_id'=:'association') and (select value->>'effective_cash_minor'='0' from jsonb_array_elements(public.salary_occurrences('2026-12-01')) where value->>'series_id'=:'association'),'leaving an association stops this unpaid remainder and all future contributions, preserving confirmed money');
select pg_temp.assert_true(public.salary_snapshot('2027-01-01')->>'estimated_income_minor'='6000','association payout remains independently managed income');
reset role;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select public.post_transaction(gen_random_uuid(),'opening',5000000,null,null,'','Cash','cash') as opening \gset
select destination_id as cash from public.transactions where id=:'opening' \gset
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-10-01","title":"Monthly contribution","kind":"obligation","amount_minor":1000,"recurring":true,"method":"cash","periods":1,"due_day":1}')->>'series_id' as contribution \gset
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'contribution','month','2026-10-01','amount_minor',1000,'account_id',:'cash'));
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'contribution','month','2026-11-01','amount_minor',400,'account_id',:'cash'))->>'id' as paid \gset
select public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',:'contribution','month','2026-11-01','scope','month','amount_minor',1500));
select pg_temp.assert_true((select value->>'paid_minor'='400' and value->>'remaining_minor'='1100' from jsonb_array_elements(public.salary_occurrences('2026-11-01')) where value->>'series_id'=:'contribution') and (select value->>'amount_minor'='1000' from jsonb_array_elements(public.salary_occurrences('2026-12-01')) where value->>'series_id'=:'contribution'),'one-month edits preserve paid entries and do not leak into future months');
select public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',:'contribution','month','2026-11-01','scope','forward','amount_minor',2000));
select pg_temp.assert_true((select value->>'amount_minor'='1000' and value->>'paid_minor'='1000' from jsonb_array_elements(public.salary_occurrences('2026-10-01')) where value->>'series_id'=:'contribution') and (select value->>'amount_minor'='2000' from jsonb_array_elements(public.salary_occurrences('2026-12-01')) where value->>'series_id'=:'contribution'),'forward edits preserve earlier confirmed months');
select public.salary_command(gen_random_uuid(),'item_cancel_occurrence',jsonb_build_object('series_id',:'contribution','month','2026-12-01'));
select pg_temp.assert_true((select value->>'remaining_minor'='0' from jsonb_array_elements(public.salary_occurrences('2026-12-01')) where value->>'series_id'=:'contribution') and (select value->>'remaining_minor'='2000' from jsonb_array_elements(public.salary_occurrences('2027-01-01')) where value->>'series_id'=:'contribution'),'cancelling one occurrence does not stop subsequent months');
select public.finance_report('2026-11-01')->'forecast'->0->>'closing_cash_minor' as closing_before \gset
select count(*) as before_stop from public.transactions \gset
select public.salary_snapshot('2026-11-01')->>'remaining_minor' as remaining_before,public.salary_snapshot('2026-11-01')->>'safe_minor' as safe_before \gset
select public.salary_command('88888888-0000-4000-8000-000000000001','item_stop',jsonb_build_object('series_id',:'contribution','month','2026-11-01'));
select public.salary_command('88888888-0000-4000-8000-000000000001','item_stop',jsonb_build_object('series_id',:'contribution','month','2026-11-01'));
select pg_temp.assert_true((select count(*)=:'before_stop'::int from public.transactions) and (select value->>'effective_cash_minor'='400' and value->>'remaining_minor'='0' from jsonb_array_elements(public.salary_occurrences('2026-11-01')) where value->>'series_id'=:'contribution') and public.salary_snapshot('2027-01-01')->>'essential_minor'='0','stop is idempotent, creates no journal, and removes only unconfirmed forecast costs');
select pg_temp.assert_true((public.salary_snapshot('2026-11-01')->>'remaining_minor')::numeric=:'remaining_before'::numeric+1600 and (public.salary_snapshot('2026-11-01')->>'safe_minor')::numeric=:'safe_before'::numeric+1600,'monthly surplus and Safe to Spend increase only by the cancelled unpaid remainder');
select pg_temp.assert_true(public.finance_report('2026-11-01')->>'expected_surplus_minor'=public.salary_snapshot('2026-11-01')->>'remaining_minor' and public.finance_report('2026-11-01')->>'safe_to_spend_minor'=public.salary_snapshot('2026-11-01')->>'safe_minor','report salary projections and Safe to Spend use the same lifecycle as the dashboard');
select pg_temp.assert_true((public.finance_report('2026-11-01')->'forecast'->0->>'closing_cash_minor')::numeric=:'closing_before'::numeric+1600,'report cashflow excludes the stopped unpaid remainder without subtracting paid money twice');
select public.salary_command(gen_random_uuid(),'payment_edit',jsonb_build_object('source','salary','id',:'paid','amount_minor',450,'account_id',:'cash'));
select pg_temp.assert_true((select value->>'effective_cash_minor'='450' and value->>'remaining_minor'='0' from jsonb_array_elements(public.salary_occurrences('2026-11-01')) where value->>'series_id'=:'contribution'),'stopped occurrences still permit atomic corrections of their confirmed payment');
select public.salary_command(gen_random_uuid(),'item_restore_occurrence',jsonb_build_object('series_id',:'contribution','month','2026-12-01'));
select pg_temp.assert_true((select value->>'remaining_minor'='2000' from jsonb_array_elements(public.salary_occurrences('2026-12-01')) where value->>'series_id'=:'contribution') and public.salary_snapshot('2027-01-01')->>'essential_minor'='0','one occurrence can be restored without restarting the stopped series');
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-11-01","title":"Accidental draft","kind":"income","amount_minor":400000,"recurring":true,"method":"cash","periods":1,"due_day":1}')->>'series_id' as draft \gset
select public.salary_command(gen_random_uuid(),'item_remove',jsonb_build_object('series_id',:'draft','month','2026-11-01'));
select pg_temp.assert_true(not exists(select 1 from jsonb_array_elements(public.salary_occurrences('2027-01-01')) where value->>'series_id'=:'draft'),'safe deletion removes an unconfirmed accidental series in every future month');
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Installment card","limit_minor":100000,"available_minor":100000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-12-10"}')->>'id' as card \gset
select public.salary_command(gen_random_uuid(),'credit_installment',jsonb_build_object('card_id',:'card','title','Recorded installment','amount_minor',30000,'date','2026-09-01','first_due','2026-10-10','periods',3))->>'id' as installment \gset
select public.salary_command(gen_random_uuid(),'credit_repay',jsonb_build_object('card_id',:'card','amount_minor',15000,'account_id',:'cash'));
select public.salary_command(gen_random_uuid(),'credit_plan_stop',jsonb_build_object('event_id',:'installment','month','2026-11-01'));
select pg_temp.assert_true((select sum(gross_minor::numeric)=10000 and sum(paid_minor::numeric)=10000 from public.credit_due_state where event_id=:'installment' and due_date='2026-10-10') and (select sum(remaining_minor::numeric)=0 from public.credit_due_state where event_id=:'installment') and (select balance_minor='0' from public.account_balances where id=:'card'),'actual installment cancellation corrects only the unpaid future debt and preserves earlier paid dues');


select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-10-01","title":"Recurring additional income","kind":"income","income_type":"additional","amount_minor":5000,"recurring":true,"method":"cash","periods":1,"due_day":1}')->>'series_id' as income \gset
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'income','month','2026-11-01','amount_minor',5500,'account_id',:'cash'));
select public.salary_command(gen_random_uuid(),'item_stop',jsonb_build_object('series_id',:'income','month','2026-11-01'));
select pg_temp.assert_true(public.salary_snapshot('2026-11-01')->>'effective_income_minor'='5500' and public.salary_snapshot('2026-12-01')->>'effective_income_minor'='0','stopped recurring income retains actual receipts but removes future forecasts');
select public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month','2026-11-01','title','Virtual card obligation','kind','obligation','amount_minor',9000,'recurring',true,'method','credit','card_id',:'card','periods',3,'due_day',1))->>'series_id' as virtual_card \gset
select public.salary_snapshot('2027-01-01')->>'card_commitment_minor' as virtual_before \gset
select public.salary_command(gen_random_uuid(),'item_stop',jsonb_build_object('series_id',:'virtual_card','month','2026-11-01'));
select pg_temp.assert_true((public.salary_snapshot('2027-01-01')->>'card_commitment_minor')::numeric<:'virtual_before'::numeric,'stopping an unconfirmed recurring card plan removes its virtual installments from future forecasts');

select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Lifecycle closure","limit_minor":10000,"available_minor":10000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-12-10"}')->>'id' as closing_card \gset
select public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month','2026-11-01','title','Stopped card plan','kind','obligation','amount_minor',100,'recurring',true,'method','visa','card_id',:'closing_card','periods',1,'due_day',1))->>'series_id' as closing_series \gset
select public.salary_command(gen_random_uuid(),'item_stop',jsonb_build_object('series_id',:'closing_series','month','2026-11-01'));
select public.salary_command(gen_random_uuid(),'item_restore_occurrence',jsonb_build_object('series_id',:'closing_series','month','2027-08-01'));
select set_config('test.closing_card',:'closing_card',true),set_config('test.closing_series',:'closing_series',true);
do $$declare failed boolean:=false;begin
 begin perform public.salary_command(gen_random_uuid(),'card_archive',jsonb_build_object('card_id',current_setting('test.closing_card')));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'restored distant card occurrences prevent unsafe card closure');
end$$;
select public.salary_command(gen_random_uuid(),'item_cancel_occurrence',jsonb_build_object('series_id',:'closing_series','month','2027-08-01'));
select public.salary_command(gen_random_uuid(),'card_archive',jsonb_build_object('card_id',:'closing_card'));
select pg_temp.assert_true((select archived_at is not null from public.accounts where id=:'closing_card'),'stopped plans do not block closing a debt-free card');
do $$declare failed boolean:=false;begin
 begin perform public.salary_command(gen_random_uuid(),'item_undo_stop',jsonb_build_object('series_id',current_setting('test.closing_series'),'month','2027-08-01'));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'archived cards cannot be silently reactivated through an old plan');
end$$;

-- A rejected correction reverses nothing and writes no idempotency marker.
select count(*) as before_failure from public.transactions \gset
select set_config('test.invalid_payment',:'paid',true);
do $$declare failed boolean:=false;begin
 begin perform public.salary_command('88888888-0000-4000-8000-000000000002','payment_edit',jsonb_build_object('source','salary','id',current_setting('test.invalid_payment'),'amount_minor',-100,'account_id',gen_random_uuid()));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed and not exists(select 1 from public.operation_requests where key='88888888-0000-4000-8000-000000000002'),'invalid payment corrections fail without a completed request');
end$$;
select pg_temp.assert_true((select count(*)=:'before_failure'::int from public.transactions),'failed corrections leave no partial compensating journals');

-- Selected due cancellation must not move another month's debt.
select public.salary_command(gen_random_uuid(),'credit_installment',jsonb_build_object('card_id',:'card','title','Selected due','amount_minor',3000,'date','2026-09-01','first_due','2026-10-10','periods',3))->>'id' as selected_plan \gset
select id as selected_due from public.credit_due_state where event_id=:'selected_plan' and due_date='2026-11-10' \gset
select public.salary_command(gen_random_uuid(),'credit_due_cancel',jsonb_build_object('due_id',:'selected_due'));
select pg_temp.assert_true((select remaining_minor::numeric=0 from public.credit_due_state where id=:'selected_due') and (select sum(remaining_minor::numeric)=2000 from public.credit_due_state where event_id=:'selected_plan'),'selected installment cancellation leaves other months unchanged');
-- Approved wishes have the same lifecycle even after partial actual spending.
select public.salary_command(gen_random_uuid(),'wish_create','{"title":"Lifecycle wish","amount_minor":1000,"method":"cash","periods":1}')->>'id' as wish \gset
select public.salary_command(gen_random_uuid(),'wish_approve',jsonb_build_object('id',:'wish','month','2026-11-01'));
select approved_series_id as wish_series from public.salary_wishlist where id=:'wish' \gset
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'wish_series','month','2026-11-01','amount_minor',400,'account_id',:'cash'));
select public.salary_command(gen_random_uuid(),'wish_edit',jsonb_build_object('id',:'wish','title','Edited approved wish','amount_minor',1500,'method','cash','periods',1));
select pg_temp.assert_true((select value->>'remaining_minor'='1100' and value->>'paid_minor'='400' from jsonb_array_elements(public.salary_occurrences('2026-11-01')) where value->>'series_id'=:'wish_series'),'approved wishlist edits update remaining forecast without changing confirmed spending');
select public.salary_command(gen_random_uuid(),'wish_cancel',jsonb_build_object('id',:'wish'));
select pg_temp.assert_true((select value->>'remaining_minor'='0' and value->>'effective_cash_minor'='400' from jsonb_array_elements(public.salary_occurrences('2026-11-01')) where value->>'series_id'=:'wish_series'),'cancelling an approved wish removes only unconfirmed spending');
select public.salary_command(gen_random_uuid(),'wish_restore',jsonb_build_object('id',:'wish'));
select pg_temp.assert_true((select value->>'remaining_minor'='1100' from jsonb_array_elements(public.salary_occurrences('2026-11-01')) where value->>'series_id'=:'wish_series'),'restoring a wish restores only its unconfirmed remainder');
select public.salary_command(gen_random_uuid(),'wish_delete',jsonb_build_object('id',:'wish'));
select pg_temp.assert_true((select deleted_at is not null from public.salary_wishlist where id=:'wish') and (select value->>'paid_minor'='400' and value->>'remaining_minor'='0' from jsonb_array_elements(public.salary_occurrences('2026-11-01')) where value->>'series_id'=:'wish_series'),'deleting an approved wish retains its paid audit history');
-- Actual legacy installment refunds correct liability rather than hiding it.
select public.obligation_command(gen_random_uuid(),'create','{"title":"Legacy cancellation","kind":"installment","amount_minor":3000,"periods":3,"start_date":"2026-10-01","existing":true}')->>'id' as contract \gset
select id as legacy_first from public.payment_schedules where obligation_id=:'contract' and due_date='2026-10-01' \gset
select public.obligation_command(gen_random_uuid(),'settle',jsonb_build_object('schedule_id',:'legacy_first','amount_minor',500,'account_id',:'cash'));
select id as legacy_due from public.payment_schedules where obligation_id=:'contract' and due_date='2026-11-01' \gset
select public.salary_command(gen_random_uuid(),'legacy_due_cancel',jsonb_build_object('schedule_id',:'legacy_due'));
select pg_temp.assert_true((select remaining_minor='0' from public.schedule_balances where id=:'legacy_due') and (select outstanding_minor='1500' from public.obligation_balances where id=:'contract'),'actual cancellation of one legacy installment reconciles liability');
select public.salary_command(gen_random_uuid(),'legacy_contract_stop',jsonb_build_object('id',:'contract','month','2026-12-01'));
select pg_temp.assert_true((select outstanding_minor='500' from public.obligation_balances where id=:'contract') and (select paid_minor='500' and remaining_minor='500' from public.schedule_balances where id=:'legacy_first') and (select remaining_minor='0' from public.schedule_balances where obligation_id=:'contract' and due_date='2026-12-01'),'stopping refunded legacy installments preserves earlier partial payments and earlier unpaid debt');

select pg_temp.assert_true(not exists(select t.id from public.transactions t join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(*)<>2 or sum(e.amount_minor)<>0),'universal lifecycle keeps every confirmed journal balanced');
set constraints all immediate;

select public.export_finance()::text as backup \gset
select encode(sha256(convert_to(:'backup','UTF8')),'hex') as digest \gset
select pg_temp.assert_true(:'backup'::jsonb->>'schema_version'='8','lifecycle exports use schema8');
reset role;
truncate public.accounts,public.transactions,public.ledger_entries,public.plan_items,public.plan_events,public.obligations,public.payment_schedules,public.obligation_payments,public.card_statements,public.operation_requests,public.import_batches,public.salary_rules,public.salary_overrides,public.salary_preferences,public.credit_profiles,public.credit_events,public.credit_dues,public.credit_applications,public.salary_payments,public.journal_reversals,public.salary_wishlist;
set constraints all deferred;
set local role authenticated;
select public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'backup','sha256',:'digest'));
select public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'backup','sha256',:'digest'));
select pg_temp.assert_true((select value->>'paid_minor'='450' and value->>'remaining_minor'='0' from jsonb_array_elements(public.salary_occurrences('2026-11-01')) where value->>'series_id'=:'contribution') and (select deleted_at is not null from public.salary_wishlist where id=:'wish') and (select stopped_from='2026-12-01' from public.obligations where id=:'contract'),'schema8 fresh restore preserves corrections, stopped series, cancelled months and deleted wishes');
set constraints all immediate;

select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$declare failed boolean:=false;begin begin perform public.salary_command(gen_random_uuid(),'item_stop','{"series_id":"11111111-1111-4111-8111-111111111111","month":"2026-11-01"}');exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'unauthorized users cannot stop another owner series');end$$;
rollback;
