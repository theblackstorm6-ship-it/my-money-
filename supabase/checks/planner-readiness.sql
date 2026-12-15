-- Read only. Run after migration 012. Every result must be true.
select 'planner_api' as check_name,to_regprocedure('public.planner_receipt(uuid,jsonb,uuid)') is not null as passed
union all select 'payment_dates',exists(select 1 from information_schema.columns where table_schema='public' and table_name='salary_payments' and column_name='payment_date')
union all select 'repayment_methods',exists(select 1 from information_schema.columns where table_schema='public' and table_name='credit_events' and column_name='settlement_channel')
union all select 'internal_methods_private',not has_function_privilege('authenticated','public.planner_clearing(text)','EXECUTE') and not has_function_privilege('anon','public.credit_workflow_command(uuid,text,jsonb)','EXECUTE')
union all select 'ledger_balanced',not exists(select 1 from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
union all select 'no_overallocated_installments',not exists(select 1 from public.credit_due_state where not cancelled and paid_minor::numeric>gross_minor::numeric)
union all select 'internal_methods_not_assets',not exists(select 1 from public.account_balances where kind='settlement_clearing');
