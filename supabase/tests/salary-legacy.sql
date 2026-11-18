-- Disposable fixture only. Verifies old clients/import/backup integrations after 006.
begin;
create function pg_temp.assert_true(ok boolean,label text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
select pg_temp.assert_true((select count(*)=2 and sum((value->>'amount_minor')::numeric)=8000 from jsonb_array_elements(public.salary_occurrences('2027-01-01')) where value->>'title'='Legacy same name'),'additive migration preserves distinct same-title recurring identities');
select public.plan_command(gen_random_uuid(),'create','{"title":"Legacy integration new item","month":"2026-11-01","due_date":"2026-11-11","kind":"requirement","mode":"direct","amount_minor":1500,"recurring":true}');
select pg_temp.assert_true(exists(select 1 from jsonb_array_elements(public.salary_occurrences('2027-01-01')) where value->>'title'='Legacy integration new item'),'old plan/import API continues syncing into virtual forecasts');
savepoint legacy_payment_check;
select id as legacy_plan from public.plan_items where title='Legacy integration new item' \gset
select id as cash from public.accounts where name='Upgrade sentinel' \gset
select public.salary_command(gen_random_uuid(),'pay',jsonb_build_object('series_id',:'legacy_plan','month','2026-11-01','amount_minor',500,'account_id',:'cash'))->>'id' as payment \gset
select set_config('test.plan',:'legacy_plan',true),set_config('test.cash',:'cash',true);
do $$declare failed boolean:=false;begin
 begin perform public.plan_command(gen_random_uuid(),'spend',jsonb_build_object('id',current_setting('test.plan'),'amount_minor',500,'account_id',current_setting('test.cash')));exception when others then failed:=true;end;
 perform pg_temp.assert_true(failed,'old client cannot pay an item already serviced by the salary budget');
end$$;
select public.salary_command(gen_random_uuid(),'reverse_payment',jsonb_build_object('id',:'payment'));
rollback to savepoint legacy_payment_check;
select balance_minor as expected_cash from public.account_balances where name='Upgrade sentinel' \gset
select jsonb_array_length(public.salary_occurrences('2027-01-01')) as expected_occurrences \gset
-- Build a version5-compatible snapshot from purely legacy records (no new journals).
select jsonb_set(public.export_finance(),'{schema_version}','5') #- '{tables,salary_rules}' #- '{tables,salary_overrides}' #- '{tables,salary_preferences}' #- '{tables,credit_profiles}' #- '{tables,credit_events}' #- '{tables,credit_dues}' #- '{tables,credit_applications}' #- '{tables,salary_payments}' #- '{tables,journal_reversals}' #- '{tables,salary_wishlist}' as backup \gset
select encode(sha256(convert_to(:'backup','UTF8')),'hex') as digest \gset
set constraints all immediate;
reset role;
-- Disposable, transaction-local fresh target only. Never run this fixture on hosted Supabase.
truncate public.accounts,public.transactions,public.ledger_entries,public.plan_items,public.plan_events,public.obligations,public.payment_schedules,public.obligation_payments,public.card_statements,public.operation_requests,public.import_batches,public.salary_rules,public.salary_overrides,public.salary_preferences,public.credit_profiles,public.credit_events,public.credit_dues,public.credit_applications,public.salary_payments,public.journal_reversals,public.salary_wishlist;
set constraints all deferred;
set local role authenticated;
select public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'backup','sha256',:'digest'));
select pg_temp.assert_true((select balance_minor=:'expected_cash' from public.account_balances where name='Upgrade sentinel') and (select count(*)=:'expected_occurrences'::int from jsonb_array_elements(public.salary_occurrences('2027-01-01'))),'version5 fresh restore preserves ledger and synchronizes legacy plans');
set constraints all immediate;
rollback;
