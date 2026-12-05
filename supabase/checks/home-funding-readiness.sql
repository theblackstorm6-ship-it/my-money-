-- Read-only metadata and integrity checks; no impersonation or financial writes.
SELECT 'migration_015_present' AS check_name,
 to_regprocedure('public.salary_snapshot_v14(date,jsonb)') IS NOT NULL AS passed
UNION ALL SELECT 'snapshot_security', EXISTS(
 SELECT 1 FROM pg_proc WHERE oid=to_regprocedure('public.salary_snapshot(date,jsonb)')
 AND prosecdef AND provolatile='s' AND proconfig=ARRAY['search_path=""']
)
UNION ALL SELECT 'anonymous_denied', NOT has_function_privilege('anon','public.salary_snapshot(date,jsonb)','EXECUTE')
UNION ALL SELECT 'old_snapshot_private', NOT has_function_privilege('authenticated','public.salary_snapshot_v14(date,jsonb)','EXECUTE')
UNION ALL SELECT 'owner_snapshot_available', has_function_privilege('authenticated','public.salary_snapshot(date,jsonb)','EXECUTE')
UNION ALL SELECT 'ledger_balanced', NOT EXISTS(
 SELECT transaction_id FROM public.ledger_entries GROUP BY transaction_id HAVING sum(amount_minor::numeric)<>0
);
