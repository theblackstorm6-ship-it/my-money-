// Emits a disposable fixture to psql. Never connects to hosted Supabase.
import { readFileSync } from "node:fs";
const plan = readFileSync("supabase/maintenance/december-plan.sql", "utf8");
const apply = readFileSync(
  "supabase/maintenance/december-cleanup-apply.sql",
  "utf8",
)
  .replace("'REPLACE_PREVIEW_SHA256'", ":'cleanup_sha'")
  .replace(
    "'my_money.cleanup_backup_verified','false'",
    "'my_money.cleanup_backup_verified','true'",
  )
  .replace(
    "'my_money.cleanup_confirmation','NOT CONFIRMED'",
    "'my_money.cleanup_confirmation','KEEP DECEMBER 2026'",
  );
process.stdout.write(
  `BEGIN;\n${plan}\nSELECT preview_sha256 AS cleanup_sha FROM mm_cleanup_fingerprint \\gset\nSELECT payload::text AS cleanup_backup FROM mm_cleanup_backup \\gset\nSELECT encode(sha256(convert_to(:'cleanup_backup','UTF8')),'hex') AS cleanup_digest \\gset\nROLLBACK;\n${apply}\n`,
);
process.stdout.write(`
CREATE FUNCTION pg_temp.cleanup_assert(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $$begin if ok is distinct from true then raise exception 'FAIL: %',label;end if;raise notice 'PASS: %',label;end$$;
SELECT pg_temp.cleanup_assert(not exists(select 1 from public.accounts where name='Cleanup unrelated November') and not exists(select 1 from public.accounts where name='Cleanup unrelated old card'),'targeted cleanup removes isolated outside-December test records');
SELECT pg_temp.cleanup_assert(exists(select 1 from public.obligation_balances where title='Cleanup retained principal' and outstanding_minor='2000'),'cleanup preserves original principal journals and actual December liability');
SELECT pg_temp.cleanup_assert(exists(select 1 from public.account_balances where name='Cleanup retained raw card' and balance_minor='-500'),'cleanup retains complete card liability including pre-event ledger transactions');
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
SET ROLE authenticated;
SELECT pg_temp.cleanup_assert(exists(select 1 from jsonb_array_elements(public.salary_occurrences('2026-12-01')) x where x->>'title'='Cleanup recurring December' and x->>'paid_minor'='300' and x->>'remaining_minor'='700') and exists(select 1 from jsonb_array_elements(public.salary_occurrences('2027-01-01')) x where x->>'title'='Cleanup recurring December'),'cleanup retains December payments by target month and future recurrence from an earlier start');
SELECT public.data_command(gen_random_uuid(),'restore',jsonb_build_object('payload_text',:'cleanup_backup','sha256',:'cleanup_digest'));
SELECT pg_temp.cleanup_assert(exists(select 1 from public.accounts where name='Cleanup unrelated November') and exists(select 1 from public.accounts where name='Cleanup unrelated old card'),'cleanup financial backup restores removed records without changing preserved December entries');
RESET ROLE;
`);

process.stdout.write(`BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
SELECT public.plan_command(gen_random_uuid(),'create','{"title":"Cleanup funded December","month":"2026-12-01","due_date":"2026-12-01","kind":"requirement","mode":"funded","amount_minor":1000,"recurring":true}')->>'id' AS funded_plan \\gset
SELECT public.plan_command(gen_random_uuid(),'fund',jsonb_build_object('id',:'funded_plan','amount_minor',500));
RESET ROLE;
${plan}
SELECT pg_temp.cleanup_assert(exists(select 1 from mm_cleanup_keep k join public.accounts a on a.id=k.id where k.table_name='accounts' and a.name='Cleanup unrelated November'),'cleanup preview retains shared cash locations required by a December funded envelope');
ROLLBACK;
`);
