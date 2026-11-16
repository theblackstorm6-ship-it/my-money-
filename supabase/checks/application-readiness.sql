-- Read-only administrator checks after applying migrations 002–005 to the existing project.
with names(name) as(values('operation_requests'),('plan_items'),('plan_events'),('obligations'),('payment_schedules'),('obligation_payments'),('card_statements'),('import_batches'))
select 'rls_and_read_'||name as check_name,coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.'||name)),false) and has_table_privilege('authenticated','public.'||name,'SELECT') as passed from names
union all
select 'no_direct_financial_writes',not exists(select 1 from (values('plan_items'),('plan_events'),('obligations'),('payment_schedules'),('obligation_payments'),('card_statements'),('operation_requests'),('import_batches'))t(name) cross join (values('anon'),('authenticated'))r(role_name) cross join(values('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'))p(privilege) where has_table_privilege(r.role_name,'public.'||t.name,p.privilege))
union all
select 'journals_balance',not exists(select 1 from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
union all
select 'schedules_not_overpaid',not exists(select 1 from public.schedule_balances where remaining_minor::numeric<0)
union all
select 'funded_envelopes_reconcile',not exists(select 1 from public.plan_balances where mode='funded' and (reserved_minor::numeric<0 or paid_minor::numeric+reserved_minor::numeric>amount_minor))
union all
select 'internal_journal_not_public',not has_function_privilege('authenticated','public.obligation_journal(uuid,text,bigint,uuid,uuid,text)','EXECUTE') and not has_function_privilege('anon','public.obligation_journal(uuid,text,bigint,uuid,uuid,text)','EXECUTE')
union all
select 'report_base_is_internal',not has_function_privilege('authenticated','public.finance_report_base(date,integer,integer)','EXECUTE')
order by check_name;
