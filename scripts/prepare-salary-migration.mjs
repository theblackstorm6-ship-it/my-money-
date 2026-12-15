// Produce a complete SQL Editor file; never connects to a database.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = await readFile(
  resolve(root, "supabase/migrations/202611170006_salary_planner.sql"),
  "utf8",
);
const preflight = (
  await readFile(
    resolve(root, "supabase/checks/before-salary-migration.sql"),
    "utf8",
  )
)
  .trim()
  .replace(/;$/, "");
const checks = await readFile(
  resolve(root, "supabase/checks/salary-readiness.sql"),
  "utf8",
);
const output = resolve(
  process.argv[2] || "/tmp/my-money-006-complete-guarded.sql",
);

// Include all newly introduced names, including helpers renamed near the end.
// A partial migration must be inspected, never silently overwritten or dropped.
const footprint = `
 with objects(present) as (
  select to_regclass('public.'||n) is not null from unnest(array['salary_rules','salary_overrides','salary_preferences','credit_profiles','credit_events','credit_dues','credit_applications','salary_payments','journal_reversals','salary_wishlist','credit_due_state','credit_profile_state']) n
  union all select to_regprocedure('public.'||n) is not null from unnest(array['billing_date(date,integer,integer,integer)','reverse_journal(uuid,uuid)','salary_occurrences(date)','make_credit_schedule(uuid,bigint,integer,date,integer)','credit_mutate(uuid,text,jsonb)','salary_command(uuid,text,jsonb)','salary_snapshot(date,jsonb)','sync_salary_legacy(uuid)','plan_into_salary()','plan_command_legacy(uuid,text,jsonb)','obligation_command_legacy(uuid,text,jsonb)']) n
  union all select exists(select 1 from pg_trigger where tgrelid=to_regclass('public.plan_items') and tgname='salary_legacy_insert' and not tgisinternal)
 ) select count(*) filter(where present) into found_objects from objects;`;

const prefix = `-- COMPLETE GUARDED MIGRATION 006. Run the ENTIRE file in the EXISTING project.
-- Do not run on a partial schema; diagnose-salary-migration.sql must show all false.
-- No table reset, Auth modification or financial-record deletion is performed.
BEGIN;
DO $migration_guard$
declare found_objects integer; checks jsonb; item record;
begin
${footprint}
 if found_objects<>0 then raise exception 'Migration 006 objects already exist (%). Nothing changed; run diagnose-salary-migration.sql and inspect the results before recovery.',found_objects;end if;
 select to_jsonb(c) into checks from (${preflight}) c;
 for item in select * from jsonb_each(checks) loop
  if item.value is distinct from 'true'::jsonb then raise exception 'Migration preflight failed: %. Nothing changed.',item.key;end if;
 end loop;
end $migration_guard$;

-- Fingerprint existing accounts in Auth and the owner allowlist, without exporting them.
CREATE TEMP TABLE my_money_006_auth_guard ON COMMIT DROP AS
select (select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u) users_hash,
       (select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o) owners_hash;

-- BEGIN ORIGINAL MIGRATION (unchanged).
`;
const suffix = `
-- END ORIGINAL MIGRATION.
DO $migration_complete$
declare found_objects integer; item record;
begin
${footprint}
 if found_objects<>24 then raise exception 'Incomplete migration: expected 24 objects, found %. Transaction rolled back.',found_objects;end if;
 for item in select * from (${checks.trim().replace(/;$/, "")}) c loop
  if item.passed is distinct from true then raise exception 'Readiness failed: %. Transaction rolled back.',item.check_name;end if;
 end loop;
 if not exists(select 1 from pg_temp.my_money_006_auth_guard g where
  g.users_hash=(select md5(coalesce(jsonb_agg(to_jsonb(u) order by u.id)::text,'[]')) from auth.users u)
  and g.owners_hash=(select md5(coalesce(jsonb_agg(to_jsonb(o) order by o.user_id)::text,'[]')) from public.authorized_users o)
 ) then raise exception 'Authentication or owner changed; transaction rolled back';end if;
end $migration_complete$;
COMMIT;

-- This result, rather than "Success. No rows returned", confirms the entire file ran.
SELECT 'MIGRATION_006_COMMITTED' AS result,
       to_regclass('public.credit_dues') IS NOT NULL AS credit_dues_exists,
       to_regprocedure('public.salary_snapshot(date,jsonb)') IS NOT NULL AS forecast_api_exists;
`;
const sql = prefix + source + suffix;
if (sql.slice(prefix.length, -suffix.length) !== source)
  throw Error("Migration source changed during packaging");
await mkdir(dirname(output), { recursive: true });
await writeFile(output, sql, { mode: 0o600 });
console.log(
  `Prepared ${output} (${sql.split("\n").length} lines). Original migration SHA-256: ${createHash("sha256").update(source).digest("hex")}`,
);
