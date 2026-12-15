# Diagnose an incomplete migration 006

Keep the same Supabase project and owner. This procedure does not reset financial data or change authentication, environment settings or integrations. Hosted administrator access is not available to this implementation session; the owner runs these steps in the existing project's SQL Editor.

## Why the success message was inconclusive

The original downloadable `006-complete-transaction.sql` contains **651 lines**. Its line **96** is exactly `grant execute on function public.billing_date(date,integer,integer,integer) to authenticated;`. `credit_dues` is created at line **38**. The file ends with `COMMIT;`, not that grant.

An approximately 96-line query ending with that grant is truncated relative to the supplied file. If its initial BEGIN executed but its final COMMIT never arrived, the tables can be rolled back when the connection closes, despite no SQL error from the fragment. A committed selection is also possible. The actual hosted state must be inspected; the success message does not establish it. The supplied ZIP/file was checked against the entire original source and was not itself truncated.

## Step 1 — inspect, without persistent changes

Open a **new query** in the existing project's Supabase SQL Editor, as `postgres`. Open `supabase/checks/diagnose-salary-migration.sql` in Notepad, copy **every line**, paste and run the whole query.

It first issues `ROLLBACK;` to abandon any uncommitted attempt in that connection. A warning that no transaction is in progress is harmless. It then reads PostgreSQL's catalogs without selecting private financial/Auth records, returning **24 named objects** with a `present` boolean.

- **All 24 false:** the new schema is absent. Proceed to Step 2.
- **Any mix of true and false:** a partial schema may have committed. Stop and share the 24 result rows. Do not drop objects, rerun 006, add `IF NOT EXISTS`, or attempt an automatic reset. The guarded file deliberately rejects this state. We will choose a targeted repair from the actual object inventory; Auth/project recreation is never needed.
- **All 24 true:** do not apply 006 again. Run the two readiness files. Missing objects, false checks or errors still require inspection; object presence alone is not proof of correct definitions.

## Step 2 — apply only to the confirmed empty 006 footprint

Re-run `supabase/checks/before-salary-migration.sql`. All six values must be true.

Use **`006-complete-guarded.sql`**, supplied as a download in chat. Open it in Notepad; use **Ctrl+A → Ctrl+C**. Clear a new SQL Editor query and paste. It has **725 lines** in this revision. Its final SELECT includes `MIGRATION_006_COMMITTED`. There are no UUID/credential placeholders. Do not use the previous 96-line query or manually assemble snippets.

Run the **entire query**, with no fragment selected. The file:

1. Refuses any existing 006 table/view/function/legacy alias/trigger before changing anything.
2. Checks prerequisites and the existing confirmed owner.
3. Runs the complete original migration unchanged in one transaction.
4. Checks all 24 objects, all 16 salary readiness results and unchanged fingerprints of Auth users and the authorized owner before committing.
5. Returns `MIGRATION_006_COMMITTED`, `credit_dues_exists = true` and `forecast_api_exists = true` after COMMIT.

If it errors, stop and share the error text. A guard rejection is intentional and must not be bypassed. Truncating a transaction before COMMIT does not install the migration. No partial snippet should be run as a workaround.

## Step 3 — verify separately

Run `supabase/checks/salary-readiness.sql`: **16 rows, all true**. Then run `supabase/checks/application-readiness.sql`: **14 rows, all true**. These require the new schema and should not be run as diagnostics for an absent/partial migration.

Once those pass, follow [the Windows local guide](WINDOWS-LOCAL.md). No deployment or hosting change is involved.

## Local evidence

The disposable PostgreSQL suite reproduces the 96-line truncated transaction and verifies its tables disappear on disconnect. It also simulates a committed billing-function fragment and verifies the guarded file refuses it without changing the schema. The complete guarded file is then applied, checked for Auth/owner preservation and readiness, and rejected on a second application. All earlier financial/security/restore regressions continue afterward. Test-fixture cleanup is confined to disposable Docker databases and must never be run in hosted Supabase.
