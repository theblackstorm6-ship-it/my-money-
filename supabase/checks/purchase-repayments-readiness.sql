-- Read-only. Run after 014; never changes financial data or login accounts.
SELECT 'repayment_state' check_name,to_regprocedure('public.credit_repayment_state(uuid,integer,text,text)') IS NOT NULL passed
UNION ALL SELECT 'repayment_preview',to_regprocedure('public.credit_repayment_preview(jsonb)') IS NOT NULL
UNION ALL SELECT 'repayment_command',to_regprocedure('public.credit_repayment_command(uuid,text,jsonb)') IS NOT NULL
UNION ALL SELECT 'anonymous_denied',NOT has_function_privilege('anon','public.credit_repayment_command(uuid,text,jsonb)','EXECUTE')
UNION ALL SELECT 'internal_functions_private',NOT has_function_privilege('authenticated','public.credit_workflow_command_v13(uuid,text,jsonb)','EXECUTE')
UNION ALL SELECT 'timestamps_guard',EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.credit_events'::regclass AND tgname='credit_event_timestamps' AND tgenabled='O')
UNION ALL SELECT 'allocation_constraint',EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.credit_applications'::regclass AND tgname='credit_allocation_cap' AND tgdeferrable AND tginitdeferred)
UNION ALL SELECT 'payment_caps',NOT EXISTS(SELECT 1 FROM public.credit_applications a JOIN public.credit_events e ON e.id=a.event_id WHERE a.kind='payment' AND NOT e.cancelled GROUP BY e.id HAVING sum(a.amount_minor)>e.amount_minor)
UNION ALL SELECT 'due_caps',NOT EXISTS(SELECT 1 FROM public.credit_due_state WHERE NOT cancelled AND paid_minor::numeric>gross_minor::numeric)
UNION ALL SELECT 'unallocated_forecast_rule',encode(sha256(convert_to(coalesce((SELECT prosrc FROM pg_proc WHERE oid=to_regprocedure('public.salary_snapshot_v6(date,jsonb)')),''),'UTF8')),'hex')='3eb8de2333d999bde2279e5534a57ccf37ede920afbcbd10f1ac1d6f3bc11272'
UNION ALL SELECT 'ledger_balanced',NOT EXISTS(SELECT 1 FROM public.transactions t LEFT JOIN public.ledger_entries le ON le.transaction_id=t.id GROUP BY t.id HAVING count(le.id)<>2 OR coalesce(sum(le.amount_minor),0)<>0);
