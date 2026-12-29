-- Read-only diagnostic for the supplied December 2026 example.
-- No credentials or UUID edits. Refuses to guess if there is not exactly one authorized owner.
BEGIN TRANSACTION READ ONLY;
SELECT set_config('request.jwt.claim.sub',CASE WHEN count(*)=1 THEN min(user_id::text) ELSE NULL END,true) FROM public.authorized_users;
SET LOCAL ROLE authenticated;
WITH s AS(SELECT public.salary_snapshot('2026-12-01') data)
SELECT '2026-12' AS plan_month,
 data->>'card_commitment_minor' AS scheduled_credit_minor,
 data->>'card_outstanding_minor' AS remaining_credit_minor,
 ((data->>'card_commitment_minor')::numeric-(data->>'card_outstanding_minor')::numeric)::text AS allocated_to_month_minor,
 data#>>'{allocation,total_planned_minor}' AS total_planned_minor,
 ((data#>>'{allocation,total_planned_minor}')::numeric-(data->>'card_commitment_minor')::numeric)::text AS direct_and_legacy_obligations_minor,
 data->'credit_reconciliation' AS actual_vs_planned,
 data->'credit_dues' AS due_breakdown
FROM s;
ROLLBACK;
