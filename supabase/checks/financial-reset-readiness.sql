-- READ ONLY: run after reset-authorized-user-finances.sql commits.
-- Every passed result must be true; every financial row_count must be zero.
with owner as (select user_id from public.authorized_users where (select count(*) from public.authorized_users)=1), counts as (
select 'salary_payments'::text as check_name,count(*)::bigint as row_count from public.salary_payments where user_id=(select user_id from owner)
union all
select 'credit_applications'::text as check_name,count(*)::bigint as row_count from public.credit_applications where user_id=(select user_id from owner)
union all
select 'credit_dues'::text as check_name,count(*)::bigint as row_count from public.credit_dues where user_id=(select user_id from owner)
union all
select 'credit_events'::text as check_name,count(*)::bigint as row_count from public.credit_events where user_id=(select user_id from owner)
union all
select 'journal_reversals'::text as check_name,count(*)::bigint as row_count from public.journal_reversals where user_id=(select user_id from owner)
union all
select 'obligation_payments'::text as check_name,count(*)::bigint as row_count from public.obligation_payments where user_id=(select user_id from owner)
union all
select 'plan_events'::text as check_name,count(*)::bigint as row_count from public.plan_events where user_id=(select user_id from owner)
union all
select 'salary_overrides'::text as check_name,count(*)::bigint as row_count from public.salary_overrides where user_id=(select user_id from owner)
union all
select 'financial_notes'::text as check_name,count(*)::bigint as row_count from public.financial_notes where user_id=(select user_id from owner)
union all
select 'salary_wishlist'::text as check_name,count(*)::bigint as row_count from public.salary_wishlist where user_id=(select user_id from owner)
union all
select 'salary_rules'::text as check_name,count(*)::bigint as row_count from public.salary_rules where user_id=(select user_id from owner)
union all
select 'payment_schedules'::text as check_name,count(*)::bigint as row_count from public.payment_schedules where user_id=(select user_id from owner)
union all
select 'obligations'::text as check_name,count(*)::bigint as row_count from public.obligations where user_id=(select user_id from owner)
union all
select 'plan_items'::text as check_name,count(*)::bigint as row_count from public.plan_items where user_id=(select user_id from owner)
union all
select 'card_statements'::text as check_name,count(*)::bigint as row_count from public.card_statements where user_id=(select user_id from owner)
union all
select 'credit_profiles'::text as check_name,count(*)::bigint as row_count from public.credit_profiles where user_id=(select user_id from owner)
union all
select 'ledger_entries'::text as check_name,count(*)::bigint as row_count from public.ledger_entries where user_id=(select user_id from owner)
union all
select 'transactions'::text as check_name,count(*)::bigint as row_count from public.transactions where user_id=(select user_id from owner)
union all
select 'accounts'::text as check_name,count(*)::bigint as row_count from public.accounts where user_id=(select user_id from owner)
union all
select 'import_batches'::text as check_name,count(*)::bigint as row_count from public.import_batches where user_id=(select user_id from owner)
union all
select 'salary_preferences'::text as check_name,count(*)::bigint as row_count from public.salary_preferences where user_id=(select user_id from owner)
union all
select 'operation_requests'::text as check_name,count(*)::bigint as row_count from public.operation_requests where user_id=(select user_id from owner)
)
select check_name,(select count(*) from owner)=1 and row_count=0 as passed,row_count from counts
union all select 'authorized_owner_preserved',(select count(*) from owner)=1,null
union all select 'auth_user_present',exists(select 1 from auth.users u join owner o on o.user_id=u.id),null
union all select 'rls_preserved',not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in('salary_payments','credit_applications','credit_dues','credit_events','journal_reversals','obligation_payments','plan_events','salary_overrides','financial_notes','salary_wishlist','salary_rules','payment_schedules','obligations','plan_items','card_statements','credit_profiles','ledger_entries','transactions','accounts','import_batches','salary_preferences','operation_requests') and not c.relrowsecurity),null
order by check_name;
