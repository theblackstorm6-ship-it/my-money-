-- Disposable fixture verification; never run in hosted Supabase.
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select reset_test.assert_true(not exists(select 1 from jsonb_each(public.export_finance()->'tables') t where jsonb_array_length(t.value)<>0),'every owner financial table is empty, including preferences and request history');
select reset_test.assert_true(public.is_owner(),'authorized owner can still use the original authentication boundary');
select reset_test.assert_true((select count(*)=2 and bool_and(encrypted_password like 'synthetic-%-hash') from auth.users) and (select count(*)=1 from public.authorized_users),'Auth users, stored login hashes and authorized owner are preserved');
select reset_test.assert_true((select value='synthetic-integration-must-remain' from public.integration_state where key='existing-connection'),'unrelated integration data remains untouched');
-- Reads and the old compatibility sync helpers cannot repopulate removed sources.
select public.sync_salary_legacy(auth.uid()),public.sync_legacy_association_plans(auth.uid());
select reset_test.assert_true(public.salary_occurrences('2026-12-01')='[]'::jsonb and public.salary_occurrences('2027-01-01')='[]'::jsonb,'December and future recurrence forecasts are empty after reset');
select reset_test.assert_true(public.salary_snapshot('2026-12-01')->>'remaining_minor'='0' and public.salary_snapshot('2026-12-01')->'items'='[]'::jsonb and public.salary_snapshot('2026-12-01')->'payments'='[]'::jsonb and public.salary_snapshot('2026-12-01')->'profiles'='[]'::jsonb,'dashboard and allocation have no old financial records');
select reset_test.assert_true(public.finance_report('2026-12-01')->>'cash_minor'='0' and public.finance_report('2026-12-01')->>'transaction_count'='0','ledger balances and financial report history are empty');
select reset_test.assert_true(not exists(select 1 from jsonb_each(public.export_finance()->'tables') t where jsonb_array_length(t.value)<>0),'ordinary reads and compatibility sync do not automatically recreate financial data');
-- Inspect the other user's exact snapshot as administrator without authorizing them again.
do $$declare entry record;records jsonb;begin
 for entry in select * from jsonb_each((select payload->'tables' from reset_test.before_data where user_id='22222222-2222-4222-8222-222222222222')) loop
  execute format('select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text),''[]''::jsonb) from public.%I r where user_id=$1',entry.key) into records using '22222222-2222-4222-8222-222222222222'::uuid;
  perform reset_test.assert_true(records=(select coalesce(jsonb_agg(v order by v::text),'[]'::jsonb) from jsonb_array_elements(entry.value) v),'other user preserved: '||entry.key);
 end loop;
end$$;
-- The authorized user can start fresh; new data is created only by an explicit action.
set role authenticated;
select public.salary_command(gen_random_uuid(),'item_create',jsonb_build_object('title','Fresh intentional salary','month',date_trunc('month',now() at time zone 'Africa/Cairo')::date,'kind','income','income_type','salary','amount_minor',100000,'recurring',true,'method','cash','periods',1,'due_day',1,'emoji','i121'));
select reset_test.assert_true((select count(*)=0 from public.accounts where user_id=auth.uid()) and public.salary_occurrences(date_trunc('month',now() at time zone 'Africa/Cairo')::date)<>'[]'::jsonb,'owner can start a new salary plan without any wallet account after reset');
select public.post_transaction(gen_random_uuid(),'opening',0,null,null,'','Fresh account','cash');
select reset_test.assert_true((select count(*)=1 from public.transactions where user_id=auth.uid()),'same existing owner can create a fresh account after reset');
reset role;
