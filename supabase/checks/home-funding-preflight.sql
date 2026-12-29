-- Read-only. No financial or authentication changes.
SELECT 'migration_014_present' AS check_name,
 to_regprocedure('public.credit_repayment_state(uuid,integer,text,text)') IS NOT NULL AS passed
UNION ALL SELECT 'migration_015_not_applied',
 to_regprocedure('public.salary_snapshot_v14(date,jsonb)') IS NULL
UNION ALL SELECT 'snapshot_present',
 to_regprocedure('public.salary_snapshot(date,jsonb)') IS NOT NULL
UNION ALL SELECT 'authorized_owner_exists', EXISTS(SELECT 1 FROM public.authorized_users)
UNION ALL SELECT 'ledger_balanced', NOT EXISTS(
 SELECT transaction_id FROM public.ledger_entries GROUP BY transaction_id HAVING sum(amount_minor::numeric)<>0
);
