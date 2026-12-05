-- READ ONLY. All results must be true before reviewing/applying migration 014.
SELECT 'migration_013_present' check_name,to_regprocedure('public.recurring_edit_preview(jsonb)') IS NOT NULL passed
UNION ALL SELECT 'migration_014_not_yet_applied',to_regprocedure('public.credit_repayment_command(uuid,text,jsonb)') IS NULL
UNION ALL SELECT 'approved_forecast_engine',encode(sha256(convert_to(coalesce((SELECT prosrc FROM pg_proc WHERE oid=to_regprocedure('public.salary_snapshot_v6(date,jsonb)')),''),'UTF8')),'hex')='e5454827c67f9ffa775378d264120c029e80ad14d344b7f30d681cfee107a78a'
UNION ALL SELECT 'owner_authorization_exists',EXISTS(SELECT 1 FROM public.authorized_users)
UNION ALL SELECT 'financial_rls_enabled',NOT EXISTS(SELECT 1 FROM pg_class WHERE oid IN('public.credit_events'::regclass,'public.credit_dues'::regclass,'public.credit_applications'::regclass) AND NOT relrowsecurity)
UNION ALL SELECT 'real_payment_caps',NOT EXISTS(SELECT 1 FROM public.credit_applications a JOIN public.credit_events e ON e.id=a.event_id WHERE a.kind='payment' AND NOT e.cancelled GROUP BY e.id HAVING sum(a.amount_minor)>e.amount_minor)
UNION ALL SELECT 'due_caps',NOT EXISTS(SELECT 1 FROM public.credit_due_state WHERE NOT cancelled AND paid_minor::numeric>gross_minor::numeric)
UNION ALL SELECT 'ledger_balanced',NOT EXISTS(SELECT 1 FROM public.transactions t LEFT JOIN public.ledger_entries le ON le.transaction_id=t.id GROUP BY t.id HAVING count(le.id)<>2 OR coalesce(sum(le.amount_minor),0)<>0);
