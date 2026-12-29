-- Disposable fixture only. Never execute in hosted Supabase.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
insert into auth.users(id) values('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');
insert into public.authorized_users values('11111111-1111-4111-8111-111111111111');
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
select public.post_transaction(gen_random_uuid(),'opening',1000000,null,null,'','Allocation cash','cash') as cash_opening \gset
select destination_id as cash from public.transactions where id=:'cash_opening' \gset
select public.post_transaction(gen_random_uuid(),'opening',2000000,null,null,'','Allocation bank','bank') as bank_opening \gset
select destination_id as bank from public.transactions where id=:'bank_opening' \gset
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-12-01","title":"Salary","kind":"income","income_type":"salary","amount_minor":2800000,"recurring":true,"method":"cash","periods":1,"due_day":1}');
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-12-01","title":"Cash plan","kind":"obligation","amount_minor":800000,"recurring":true,"method":"cash","payment_channel":"cash","periods":1,"due_day":1}')->>'series_id' as cash_plan \gset
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-12-01","title":"Debit plan","kind":"obligation","amount_minor":600000,"recurring":true,"method":"cash","payment_channel":"debit","periods":1,"due_day":1}')->>'series_id' as debit_plan \gset
select public.salary_snapshot('2026-12-01')->'allocation' as allocation \gset
select pg_temp.assert_true(:'allocation'::jsonb->>'cash_required_minor'='800000' and :'allocation'::jsonb->>'debit_required_minor'='600000' and :'allocation'::jsonb->>'bank_required_minor'='0' and :'allocation'::jsonb->>'projected_remaining_minor'='1400000','28000 salary minus 8000 cash and 6000 debit leaves 14000 with no invented account balance');
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'cash_plan','month','2026-12-01','amount_minor',300000,'account_id',:'cash','payment_channel','cash'));
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'debit_plan','month','2026-12-01','amount_minor',600000,'account_id',:'bank','payment_channel','debit'));
select public.salary_snapshot('2026-12-01')->'allocation' as allocation \gset
select pg_temp.assert_true(:'allocation'::jsonb->>'cash_paid_minor'='300000' and :'allocation'::jsonb->>'cash_required_minor'='500000' and :'allocation'::jsonb->>'debit_paid_minor'='600000' and :'allocation'::jsonb->>'debit_required_minor'='0' and :'allocation'::jsonb->>'projected_remaining_minor'='1400000','confirming cash and debit payments changes outstanding allocation without counting expenses twice');
select public.salary_command('99999999-0000-4000-8000-000000000001','withdrawal',jsonb_build_object('source_id',:'bank','destination_id',:'cash','amount_minor',800000));
select public.salary_command('99999999-0000-4000-8000-000000000001','withdrawal',jsonb_build_object('source_id',:'bank','destination_id',:'cash','amount_minor',800000));
select pg_temp.assert_true(public.salary_snapshot('2026-12-01')->>'remaining_minor'='1400000' and (select sum(balance_minor::numeric)=2100000 from public.account_balances where kind in('cash','bank')) and (select count(*)=1 from public.transactions where kind='transfer'),'withdrawals are idempotent transfers, preserving total cash and salary forecasts');
select public.salary_command(gen_random_uuid(),'item_create','{"month":"2026-12-01","title":"Split plan","kind":"obligation","amount_minor":100000,"recurring":true,"method":"cash","payment_channel":"split","cash_share_minor":40000,"periods":1,"due_day":1}')->>'series_id' as split_plan \gset
select public.salary_command('99999999-0000-4000-8000-000000000002','pay_split',jsonb_build_object('series_id',:'split_plan','month','2026-12-01','parts',jsonb_build_array(jsonb_build_object('payment_channel','cash','amount_minor',40000,'account_id',:'cash'),jsonb_build_object('payment_channel','debit','amount_minor',60000,'account_id',:'bank'))));
select public.salary_command('99999999-0000-4000-8000-000000000002','pay_split',jsonb_build_object('series_id',:'split_plan','month','2026-12-01','parts',jsonb_build_array(jsonb_build_object('payment_channel','cash','amount_minor',40000,'account_id',:'cash'),jsonb_build_object('payment_channel','debit','amount_minor',60000,'account_id',:'bank'))));
select pg_temp.assert_true((select count(*)=2 and sum(amount_minor)=100000 from public.salary_payments where series_id=:'split_plan') and (select value->>'remaining_minor'='0' from jsonb_array_elements(public.salary_occurrences('2026-12-01')) where value->>'series_id'=:'split_plan'),'split cash/debit payments post each portion exactly once against one obligation');
select set_config('test.cash_plan',:'cash_plan',true),set_config('test.cash',:'cash',true);
select count(*) as before_failure from public.transactions \gset
do $$declare failed boolean:=false;begin begin perform public.salary_command(gen_random_uuid(),'pay_split',jsonb_build_object('series_id',current_setting('test.cash_plan'),'month','2026-12-01','parts',jsonb_build_array(jsonb_build_object('payment_channel','cash','amount_minor',100,'account_id',current_setting('test.cash')),jsonb_build_object('payment_channel','debit','amount_minor',100,'account_id',gen_random_uuid()))));exception when others then failed:=true;end;perform pg_temp.assert_true(failed,'invalid second split portion rejects the entire request');end$$;
select pg_temp.assert_true((select count(*)=:'before_failure'::int from public.transactions),'failed split payments leave no partial financial entries');
select public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',:'cash_plan','month','2026-12-01','scope','month','payment_channel','debit'));
select pg_temp.assert_true((public.salary_snapshot('2026-12-01')->'allocation'->>'cash_paid_minor')='340000' and (public.salary_snapshot('2026-12-01')->'allocation'->>'debit_required_minor')='500000','changing payment method moves only unpaid planning and preserves historical payment channels');
select public.salary_command(gen_random_uuid(),'item_stop',jsonb_build_object('series_id',:'cash_plan','month','2026-12-01'));
select pg_temp.assert_true((public.salary_snapshot('2026-12-01')->'allocation'->>'debit_required_minor')='0','stopping a recurring obligation removes its unpaid debit allocation');

select public.salary_command(gen_random_uuid(),'item_edit',jsonb_build_object('series_id',:'debit_plan','month','2027-01-01','scope','forward','amount_minor',700000));
select pg_temp.assert_true((select value->>'payment_channel'='debit' and value->>'amount_minor'='700000' from jsonb_array_elements(public.salary_occurrences('2027-02-01')) where value->>'series_id'=:'debit_plan') and (select value->>'paid_minor'='600000' from jsonb_array_elements(public.salary_occurrences('2026-12-01')) where value->>'series_id'=:'debit_plan'),'forward edits retain debit allocation while preserving earlier confirmed receipts');
select pg_temp.assert_true(not exists(select 1 from public.accounts where kind='credit_card'),'debit payments never create credit card accounts or liabilities');
select public.salary_command(gen_random_uuid(),'credit_configure','{"name":"Actual credit","limit_minor":500000,"available_minor":500000,"statement_day":20,"due_day":10,"due_offset":1,"opening_due":"2026-12-10"}')->>'id' as credit_card \gset
select public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('month','2026-12-01','title','Legacy Visa credit semantics','kind','obligation','amount_minor',30000,'recurring',false,'method','visa','card_id',:'credit_card','periods',1,'due_day',1))->>'series_id' as credit_plan \gset
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'credit_plan','month','2026-12-01','amount_minor',30000,'first_due','2027-01-10'));
select pg_temp.assert_true((select balance_minor='-30000' from public.account_balances where id=:'credit_card') and public.salary_snapshot('2027-01-01')->'allocation'->>'bank_required_minor'='30000','historical visa means credit debt and repayments reserve bank funds in their due month');


select public.obligation_command(gen_random_uuid(),'create','{"title":"Legacy method planning","kind":"installment","amount_minor":20000,"periods":2,"start_date":"2026-12-01","existing":true}')->>'id' as legacy_contract \gset
select public.salary_command(gen_random_uuid(),'legacy_payment_channel',jsonb_build_object('obligation_id',:'legacy_contract','month','2026-12-01','scope','month','payment_channel','cash'));
select pg_temp.assert_true(public.salary_snapshot('2026-12-01')->'allocation'->>'cash_required_minor'='10000' and public.salary_snapshot('2026-12-01')->'allocation'->>'bank_required_minor'='0','existing installment obligations support cash planning for one month');
select public.salary_command(gen_random_uuid(),'legacy_payment_channel',jsonb_build_object('obligation_id',:'legacy_contract','month','2027-01-01','scope','forward','payment_channel','debit'));
select pg_temp.assert_true((select value->>'payment_channel'='debit' from jsonb_array_elements(public.salary_snapshot('2027-01-01')->'legacy_schedules') where value->>'obligation_id'=:'legacy_contract') and public.salary_snapshot('2027-01-01')->'allocation'->>'bank_required_minor'='30000','legacy forward debit planning preserves separately reserved credit repayments');
select id as legacy_due from public.payment_schedules where obligation_id=:'legacy_contract' and due_date='2026-12-01' \gset
select public.salary_command(gen_random_uuid(),'legacy_pay',jsonb_build_object('schedule_id',:'legacy_due','amount_minor',10000,'payment_channel','cash','account_id',:'cash'));
select pg_temp.assert_true(public.salary_snapshot('2026-12-01')->'allocation'->>'cash_required_minor'='0' and public.salary_snapshot('2026-12-01')->'allocation'->>'cash_paid_minor'='350000','legacy repayments retain actual payment channels without a second expense');


select transaction_id as legacy_receipt from public.obligation_payments where schedule_id=:'legacy_due' and not exists(select 1 from public.journal_reversals j where j.original_id=transaction_id) \gset
select public.salary_command(gen_random_uuid(),'payment_edit',jsonb_build_object('source','legacy','transaction_id',:'legacy_receipt','amount_minor',10000,'account_id',:'bank','payment_channel','debit'))->>'transaction_id' as corrected_legacy_receipt \gset
select pg_temp.assert_true(exists(select 1 from public.journal_reversals where original_id=:'legacy_receipt') and exists(select 1 from jsonb_array_elements(public.salary_snapshot('2026-12-01')->'payments') p where p->>'transaction_id'=:'corrected_legacy_receipt' and p->>'payment_channel'='debit'),'legacy payment method corrections preserve the original and label the replacement debit receipt');
select id as debit_receipt from public.salary_payments where series_id=:'debit_plan' and month='2026-12-01' and not exists(select 1 from public.journal_reversals j where j.original_id=transaction_id) \gset
select public.salary_snapshot('2026-12-01')->>'remaining_minor' as before_channel_correction \gset
select public.salary_command(gen_random_uuid(),'payment_edit',jsonb_build_object('source','salary','id',:'debit_receipt','amount_minor',600000,'account_id',:'cash','payment_channel','cash'))->>'id' as corrected_salary_receipt \gset
select pg_temp.assert_true((select payment_channel='cash' from public.salary_payments where id=:'corrected_salary_receipt') and public.salary_snapshot('2026-12-01')->>'remaining_minor'=:'before_channel_correction','confirmed debit-to-cash corrections preserve salary forecasts and retain historical receipts');
select pg_temp.assert_true((public.salary_snapshot('2026-12-01')->'allocation'->>'total_planned_minor')::numeric=(public.salary_snapshot('2026-12-01')->>'effective_income_minor')::numeric-(public.salary_snapshot('2026-12-01')->>'remaining_minor')::numeric,'all allocation buckets reconcile exactly to the salary forecast after payment corrections');

select pg_temp.assert_true(not exists(select t.id from public.transactions t join public.ledger_entries e on e.transaction_id=t.id group by t.id having sum(e.amount_minor)<>0),'all allocation and withdrawal journals balance');
set constraints all immediate;
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
do $$declare failed boolean:=false;begin begin perform public.salary_snapshot('2026-12-01');exception when insufficient_privilege then failed:=true;end;perform pg_temp.assert_true(failed,'unauthorized users cannot read salary allocation');end$$;
rollback;
