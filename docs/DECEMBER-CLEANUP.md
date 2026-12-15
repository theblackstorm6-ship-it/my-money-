# December 2026 cleanup — preview first

**Status: no hosted records have been inspected or deleted by this update.** No hosted database credentials are available to this development session. The application never runs the cleanup automatically. Migration 009 adds payment planning only; it does not clean data.

## Your first action

After migration 009 succeeds, open the **existing** Supabase project's SQL Editor as `postgres`. Run the entire `supabase/checks/december-cleanup-preview.sql` file. It writes temporary planning tables only, and ends in `ROLLBACK`.

Pause financial entry while reviewing/performing cleanup. Any new data invalidates the fingerprint.

Review its result sets:

1. `preview_sha256`: identifies this exact financial snapshot **and its preservation/deletion decisions**. Changed records or changed decisions invalidate it.
2. Counts per table: preserved records and proposed deletions.
3. The exact private records marked **PRESERVE** or **PROPOSE DELETE**. Check your December entries and their relationships here. Do not post these financial rows in chat.
4. A private `financial_backup_envelope` JSON object with its checksum. Copy only that cell’s object (starting with `{"format":`), save it as a `.json` file, and keep it private. Settings → Restore can verify the file without applying it. This is financial data, not an Auth/schema backup.

You may share only the summary counts and questions about unexpected classifications. Do not run the apply file yet. Confirm the actual reviewed preview explicitly before proceeding.

## What the plan preserves

- December salary/income/obligation rules, including essential recurring definitions that began earlier, and future versions of the same December series.
- Confirmations by **financial target month**, even when entered in November. Financial movement timestamps are used only for independent movements and explicit card financial dates, not as a blanket deletion filter.
- December card dues, their purchases, complete relevant card histories, profiles and allocations. Retaining the complete card history is deliberately conservative: isolated old cards can be removed, but unrelated transactions on a required card remain for review rather than silently changing real liability.
- Existing contracts with December schedules, their complete payment schedules, original principal journals, adjustments and payment histories. Repayments cannot be detached from principal.
- Account locations, necessary opening balances, complete ledger journals, both sides of reversals, and earlier legacy plan parents required by December items.
- The shared cash/bank pool backing a retained legacy funded envelope, even when that old reserve has no direct account reference. These ambiguous locations are retained for explicit review.
- Undated wishlist items, which cannot safely be classified by financial target month, and December-approved wishes.
- All salary preferences, settings and idempotency history. All authentication/users/owner membership, schema, migrations, RLS, environment settings and integrations remain untouched.

Only isolated records outside this closure become deletion candidates. Earlier recurring definitions are unchanged, so an older month may still show a **virtual** occurrence from a preserved series. The procedure does not create duplicate December items. It does not infer that all pre-December data is unwanted.

## Required backup and confirmation

Before destructive execution:

1. Make a fresh **pgAdmin Custom-format database backup**, including schema and data, the `public` and `auth` schemas, and authorized-owner records. Do not use “Only data” or “Only schemas”. Keep it securely outside the project/GitHub.
2. Verify the backup file exists and the backup process completed without errors. Restore it into a **separate local PostgreSQL test database**, never over hosted Supabase. Verify public tables, December counts, `auth.users` and `authorized_users`. Supabase-managed roles/extensions can require local restore configuration; if restore fails, stop and resolve it before cleanup. Successful backup creation alone is not proof of recoverability.
3. Save the private app-data backup from the preview as an additional recovery source. App JSON excludes Auth/schema and cannot replace the full database backup. A disposable automated test proves financial deletion/restore round-tripping, not the recoverability of your particular pgAdmin backup.
4. Review the exact preview and explicitly approve it. If any proposed deletion is unexpected, stop and revise the preservation plan first. No automatic cleanup is authorized merely by running the read-only preview.

## Guarded execution — only after those steps

`supabase/maintenance/december-cleanup-apply.sql` is provided for review. By default it **refuses to run**. After explicit approval of the preview and a successful separate backup restore, its three configuration values must be set deliberately:

- Replace `REPLACE_PREVIEW_SHA256` with the exact reviewed fingerprint.
- Change `cleanup_backup_verified` from `false` to `true` only after recovery verification.
- Change `NOT CONFIRMED` to the exact phrase `KEEP DECEMBER 2026` only to confirm this deletion.

Run the whole file, never selected fragments. It recomputes the closure and fingerprint, serializes with financial writes, deletes only reviewed owner records, checks every preserved row is unchanged, checks Auth/owner hashes and all balanced journals, then commits. Errors roll back the entire transaction. The journal deletion trigger is suspended only inside this guarded administrator transaction and re-enabled before integrity verification; no application deletion permission is added.

Require final result **DECEMBER_CLEANUP_COMMITTED**. Then rerun `payment-allocation-readiness.sql`, review December and January in the app, and compare December records with your saved preview. Do not reset the project or Auth. A fresh preview is required if any data changed after review.
