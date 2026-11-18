# One-time complete financial reset

The owner explicitly approved deleting **all** experimental financial data, including December 2026. That approval supersedes the earlier December-preservation cleanup for this reset. No further preservation/confirmation flags or UUID editing are required.

**Hosted status: not executed by this development session.** Administrator database access is unavailable here. The file was tested against disposable PostgreSQL using the actual migrations 001–009.

## Run the single file

1. Close every My Money browser/PWA tab. Stop the Windows dev server with **Ctrl+C**. This discards old open forms and prevents them from posting after the reset.
2. In the **existing** Supabase project's SQL Editor, use the **postgres** administrator role. Open a new query and paste the entire contents of **`supabase/maintenance/reset-authorized-user-finances.sql`**. Nothing in the SQL needs editing. Run the whole file, not selected fragments.
3. Require the final row **`FINANCIAL_RESET_COMMITTED`**, with `financial_data_empty`, `auth_preserved`, `authorized_users_preserved`, `other_users_preserved` and `schema_and_security_preserved` all **true**, and `financial_tables_checked = 21`. The deleted-row count depends on your data. “Success. No rows returned” alone is not sufficient.
4. Start the same application again using `npm.cmd run dev` and open the localhost URL. Your existing login remains. Accounts, income, obligations, payments, wishlist, balances and future recurrences start empty. You can create new real records normally.

This is a deliberately destructive, one-time file for the approved experimental data. Do not rerun it after entering new real records. Do not run a database/project reset or reapply migrations. If an error appears, the transaction cannot commit; share only the error text. If the SQL Editor retains a failed transaction, run `ROLLBACK;` before investigating.

## Scope and protection

- Automatically selects the **single existing authorized owner**. Zero or multiple authorized owners cause refusal instead of guessing.
- Removes this owner's rows from all 21 financial tables, including system ledger accounts, ledger entries, all month/date ranges, historical associations, recurring rules/overrides, salary preferences/buffers, card profiles/events/schedules/allocations/statements, old planner/envelope data, import staging and operation-request history.
- Uses owner-scoped `DELETE` in foreign-key order, never a public-table `TRUNCATE`, `CASCADE`, schema drop or Auth reset.
- Serializes with financial RPC writes, checks the known schema and rejects unfamiliar owner tables, cascading foreign keys or unexpected delete triggers.
- Temporarily suspends only the journal-deletion balance trigger **inside the transaction**, restores it before verification, and compares the permanent public schema, function/grant, constraint, index, trigger and RLS-policy signatures.
- Verifies every target table is empty, every other user's financial row is unchanged, and all Auth-user/password-hash and authorized-owner rows are unchanged. Failure rolls back every deletion and trigger-state change.
- Leaves Auth, login credentials, `authorized_users`, migrations, connections, GitHub, Cloudflare Pages, environment files, integrations and application code unchanged. No persistent reset function, new migration, scheduled reset or application feature is installed.

All source records for the app's recurrence and compatibility adapters are removed. Automated reads do not restore them. Opening a new account or restoring an old backup is an **explicit** new operation; do not restore an old financial backup if you want the fresh start to remain.

SQL cannot erase browser-only storage. The old prototype cache `my-money:salary-forecast:v1`, if present, is review-only and is **not automatically imported** by the current app. Pending-browser recovery stores only opaque request IDs, not financial payloads. Closing tabs before the reset prevents stale in-memory forms from posting. Keep Auth storage/cookies and the existing `.env.local`; do not clear all browser storage or change credentials.

## Validation

`bash scripts/test-full-reset.sh` applies migrations 001–009 in disposable PostgreSQL, populates all 21 financial tables for two synthetic users, and runs the exact delivered SQL. **37 assertions passed**, covering ambiguous-owner/schema refusal, rollback of a cross-user foreign-key conflict, empty December/future forecasts, no automatic re-creation, unchanged other-user records/Auth/integration data, restored trigger state and explicit fresh-account creation by the same owner afterward. This does not claim the hosted database was reset.
