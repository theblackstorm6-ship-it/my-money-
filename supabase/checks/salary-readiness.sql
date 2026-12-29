-- Read-only after migration 006. No amounts, account IDs or private records are returned.
with names(name) as(values('salary_rules'),('salary_overrides'),('salary_preferences'),('credit_profiles'),('credit_events'),('credit_dues'),('credit_applications'),('salary_payments'),('journal_reversals'),('salary_wishlist'))
select 'owner_rls_'||name as check_name,coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.'||name)),false) and has_table_privilege('authenticated','public.'||name,'SELECT') and not has_table_privilege('anon','public.'||name,'SELECT') as passed from names
union all
select 'no_direct_writes',not exists(select 1 from (values('salary_rules'),('salary_overrides'),('salary_preferences'),('credit_profiles'),('credit_events'),('credit_dues'),('credit_applications'),('salary_payments'),('journal_reversals'),('salary_wishlist'))t(name) cross join(values('anon'),('authenticated'))r(role_name) cross join(values('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'))p(privilege) where has_table_privilege(r.role_name,'public.'||t.name,p.privilege))
union all
select 'internal_helpers_private',not has_function_privilege('authenticated','public.credit_mutate(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.credit_mutate(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.reverse_journal(uuid,uuid)','EXECUTE') and not has_function_privilege('authenticated','public.sync_salary_legacy(uuid)','EXECUTE') and not has_function_privilege('authenticated','public.plan_command_legacy(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('authenticated','public.obligation_command_legacy(uuid,text,jsonb)','EXECUTE')
union all
select 'api_authorization',has_function_privilege('authenticated','public.salary_snapshot(date,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_snapshot(date,jsonb)','EXECUTE') and has_function_privilege('authenticated','public.salary_command(uuid,text,jsonb)','EXECUTE') and not has_function_privilege('anon','public.salary_command(uuid,text,jsonb)','EXECUTE')
union all
select 'journals_still_balance',not exists(select t.id from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
union all
select 'paid_card_allocations_bounded',not exists(select d.id from public.credit_dues d join public.credit_applications a on a.due_id=d.id join public.credit_events e on e.id=a.event_id where not e.cancelled group by d.id having sum(a.amount_minor)>d.amount_minor)
union all
select 'opening_allocations_bounded',not exists(select 1 from public.credit_profiles p where coalesce((select sum(e.amount_minor) from public.credit_events e where e.card_id=p.card_id and e.kind='opening' and not e.cancelled),0)+coalesce((select sum(a.amount_minor) from public.credit_applications a join public.credit_events e on e.id=a.event_id where e.card_id=p.card_id and not e.cancelled and a.due_id is null and a.kind='payment'),0)>p.opening_minor)
order by check_name;
