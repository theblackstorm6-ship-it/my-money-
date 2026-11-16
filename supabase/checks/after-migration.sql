-- Read-only readiness checks, run as postgres in the Supabase SQL Editor.
-- Every row must pass, except exactly_one_owner may be false before provisioning.
with expected_tables(name) as (values('authorized_users'),('accounts'),('transactions'),('ledger_entries'))
select 'rls_'||e.name as check_name,coalesce(c.relrowsecurity,false) as passed
 from expected_tables e left join pg_namespace n on n.nspname='public'
 left join pg_class c on c.relnamespace=n.oid and c.relname=e.name
union all
select 'balance_view_security_invoker',coalesce((select 'security_invoker=true'=any(reloptions) from pg_class where oid=to_regclass('public.account_balances')),false)
union all
select 'authenticated_can_read',bool_and(has_table_privilege('authenticated','public.'||name,'SELECT')) from (values('accounts'),('transactions'),('ledger_entries'),('account_balances')) t(name)
union all
select 'no_direct_client_writes',not exists(select 1 from (values('anon'),('authenticated')) r(role_name) cross join (values('authorized_users'),('accounts'),('transactions'),('ledger_entries'),('account_balances')) t(name) cross join (values('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE')) p(privilege) where has_table_privilege(r.role_name,'public.'||t.name,p.privilege))
union all
select 'allowlist_not_client_readable',not has_table_privilege('authenticated','public.authorized_users','SELECT') and not has_table_privilege('anon','public.authorized_users','SELECT')
union all
select 'authenticated_rpc_enabled',has_function_privilege('authenticated','public.post_transaction(uuid,text,bigint,uuid,uuid,text,text,text)','EXECUTE')
union all
select 'anonymous_rpc_disabled',not has_function_privilege('anon','public.post_transaction(uuid,text,bigint,uuid,uuid,text,text,text)','EXECUTE')
union all
select 'rpc_security_definer_fixed_path',coalesce((select prosecdef and 'search_path=""'=any(proconfig) from pg_proc where oid=to_regprocedure('public.post_transaction(uuid,text,bigint,uuid,uuid,text,text,text)')),false)
union all
select 'deferred_balance_triggers',(select count(*)=2 and bool_and(tgdeferrable and tginitdeferred and tgenabled='O') from pg_trigger where tgrelid in ('public.transactions'::regclass,'public.ledger_entries'::regclass) and tgname in ('balanced_entries','balanced_transaction'))
union all
select 'owner_select_policies',count(*)=3 and bool_and(cmd='SELECT' and roles=array['authenticated']::name[] and qual like '%user_id%' and qual like '%auth.uid()%' and qual like '%is_owner()%') from pg_policies where schemaname='public' and (tablename,policyname) in (('accounts','own_accounts'),('transactions','own_transactions'),('ledger_entries','own_entries'))
union all
select 'anonymous_finance_reads_disabled',not exists(select 1 from (values('accounts'),('transactions'),('ledger_entries')) t(name) where has_table_privilege('anon','public.'||t.name,'SELECT'))
union all
select 'exactly_one_owner',(select count(*)=1 from public.authorized_users)
order by check_name;
