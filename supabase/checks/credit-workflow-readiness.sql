select 'credit_workflow_command' as check_name,to_regprocedure('public.credit_workflow_command(uuid,text,jsonb)') is not null as passed
union all select 'credit_card_details',to_regprocedure('public.credit_card_details(uuid,integer)') is not null
union all select 'category_column',exists(select 1 from information_schema.columns where table_schema='public' and table_name='credit_events' and column_name='category')
union all select 'statement_minimum',exists(select 1 from information_schema.columns where table_schema='public' and table_name='card_statements' and column_name='minimum_minor')
union all select 'no_anonymous_access',not has_function_privilege('anon','public.credit_workflow_command(uuid,text,jsonb)','EXECUTE')
union all select 'ledger_balanced',not exists(select 1 from public.transactions t left join public.ledger_entries e on e.transaction_id=t.id group by t.id having count(e.id)<>2 or coalesce(sum(e.amount_minor),0)<>0)
union all select 'no_installment_overallocation',not exists(select 1 from public.credit_due_state where not cancelled and paid_minor::numeric>gross_minor::numeric);
