-- Read-only metadata and integrity checks; no impersonation or financial writes.
SELECT 'migration_016_present' AS check_name,
 to_regprocedure('public.salary_snapshot_v15(date,jsonb)') IS NOT NULL AS passed
UNION ALL SELECT 'receipt_supports_remainder', pg_get_functiondef('public.planner_receipt(uuid,jsonb,uuid)'::regprocedure) LIKE '%keep_remaining%'
UNION ALL SELECT 'receipt_private', NOT has_function_privilege('authenticated','public.planner_receipt(uuid,jsonb,uuid)','EXECUTE')
UNION ALL SELECT 'anonymous_denied', NOT has_function_privilege('anon','public.salary_snapshot(date,jsonb)','EXECUTE')
UNION ALL SELECT 'old_snapshot_private', NOT has_function_privilege('authenticated','public.salary_snapshot_v15(date,jsonb)','EXECUTE')
UNION ALL SELECT 'ledger_balanced', NOT EXISTS(
 SELECT transaction_id FROM public.ledger_entries GROUP BY transaction_id HAVING sum(amount_minor::numeric)<>0
);
