// Packages migration 008 unchanged for manual Supabase SQL Editor execution.
import { readFileSync, writeFileSync } from "node:fs";
const source = readFileSync(
  "supabase/migrations/202611180008_universal_item_lifecycle.sql",
  "utf8",
);
const checks = readFileSync(
  "supabase/checks/universal-lifecycle-readiness.sql",
  "utf8",
)
  .trim()
  .replace(/;$/, "");
const header = `-- COMPLETE migration 008 for the EXISTING My Money project after successful 007.
-- Run this entire file ONCE, with no text selected. Nothing needs editing.
-- Preserves authentication, authorized owner and all existing financial journals.
BEGIN;
DO $preflight$
begin
 if to_regprocedure('public.salary_command_v6(uuid,text,jsonb)') is null or not exists(select 1 from information_schema.columns where table_schema='public' and table_name='accounts' and column_name='archived_at') then raise exception 'Complete migration 007 first';end if;
 if to_regprocedure('public.salary_command_v7(uuid,text,jsonb)') is not null or exists(select 1 from information_schema.columns where table_schema='public' and table_name='salary_rules' and column_name in('stopped_from','live_plan','legacy_obligation_id')) or exists(select 1 from information_schema.columns where table_schema='public' and ((table_name='obligations' and column_name='stopped_from') or (table_name='salary_wishlist' and column_name='cancelled_at'))) then raise exception '008 objects already exist. Do not rerun; inspect universal-lifecycle-readiness.sql';end if;
 if (select count(*) from public.authorized_users)<>1 then raise exception 'Expected exactly one existing authorized owner';end if;
end $preflight$;
CREATE TEMP TABLE my_money_008_preservation_guard ON COMMIT DROP AS
select (select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u) users_hash,
 (select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o) owners_hash,
 (select md5(coalesce(jsonb_agg(to_jsonb(t) order by t.id)::text,'[]')) from public.transactions t) transactions_hash,
 (select md5(coalesce(jsonb_agg(to_jsonb(e) order by e.id)::text,'[]')) from public.ledger_entries e) entries_hash;
-- BEGIN ORIGINAL MIGRATION 008 (unchanged).
`;
const footer = `
-- END ORIGINAL MIGRATION 008.
DO $verification$
declare item record;
begin
 for item in select * from (${checks}) checks loop
  if item.passed is distinct from true then raise exception 'Readiness failed: %. Transaction rolled back.',item.check_name;end if;
 end loop;
 if not exists(select 1 from pg_temp.my_money_008_preservation_guard g where
 g.users_hash=(select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u)
 and g.owners_hash=(select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o)
 and g.transactions_hash=(select md5(coalesce(jsonb_agg(to_jsonb(t) order by t.id)::text,'[]')) from public.transactions t)
 and g.entries_hash=(select md5(coalesce(jsonb_agg(to_jsonb(e) order by e.id)::text,'[]')) from public.ledger_entries e)
 ) then raise exception 'Authentication, owner or confirmed journal changed; transaction rolled back';end if;
end $verification$;
COMMIT;
WITH readiness AS (${checks})
SELECT CASE WHEN bool_and(passed) THEN 'MIGRATION_008_COMMITTED' ELSE 'MIGRATION_008_INCOMPLETE' END AS result, bool_and(passed) AS lifecycle_ready FROM readiness;
`;
const target =
  process.argv[2] ?? "supabase/checks/008-complete-transaction.sql";
writeFileSync(target, header + source + footer);
console.log("Prepared complete guarded migration 008: " + target);
