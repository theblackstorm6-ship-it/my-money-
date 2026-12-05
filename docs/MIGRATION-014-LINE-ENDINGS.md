# Migration 014: verified production line-ending mismatch

The owner supplied a catalog diagnostic for the existing hosted `public.salary_snapshot_v6(date,jsonb)`. This is analysis of that supplied definition, not direct administrator access to production. No hosted repair or migration is claimed applied.

## Exact difference

| Property | Approved migration 006 | Supplied production definition |
| --- | --- | --- |
| UTF-8 bytes | 13,532 | 13,622 |
| LF characters | 90 | 90 |
| CR characters | 0 | 90 |
| Body SHA-256 | `e5454827c67f9ffa775378d264120c029e80ad14d344b7f30d681cfee107a78a` | `5f51530b3a53a3347004a72c245476889c2587f111f3ba397e79a09987d01e82` |

The uploaded raw source hashes exactly to its reported production SHA. Replacing its **90 CRLF pairs with LF** makes every byte identical to migration 006 and the guarded 006 recovery package. There are no other differences and no line endings inside single-quoted SQL strings. The supplied declaration is PL/pgSQL, STABLE, SECURITY DEFINER, JSONB return, default NULL JSONB scenario, and empty search_path, as expected. No financial calculation differs. The raw hash correctly rejected different bytes; this was not a failed ledger or balance check.

## Safe manual procedure

1. Keep the existing private backup. Run the complete [`repair-forecast-engine-line-endings.sql`](../supabase/checks/repair-forecast-engine-line-endings.sql) in the existing Supabase SQL Editor. No UUID or password edits are required. It permits only the exact reviewed production hash, verifies the normalized body against the **unchanged original approved hash**, and replaces only that body through the existing function declaration. Any unexpected definition, metadata change or failed post-check rolls back the transaction. An already-canonical body is a no-op.
2. Rerun the **unchanged** [`purchase-repayments-preflight.sql`](../supabase/checks/purchase-repayments-preflight.sql). All eight checks must return true. If any fails, stop. Do not substitute a new expected hash.
3. Download the latest [`202612050014_purchase_repayments.sql`](../supabase/migrations/202612050014_purchase_repayments.sql) from the deployed feature branch and review/apply the complete file. The original migration input guard is unchanged. The updated file also handles a Windows CRLF paste of its newly created forecast body: it verifies that exact reviewed encoding, canonicalizes it inside the migration transaction, preserves its metadata, and requires the exact LF output hash. This prevents the same formatting mismatch at the final readiness check.
4. Run [`purchase-repayments-readiness.sql`](../supabase/checks/purchase-repayments-readiness.sql); all eleven checks must be true. Reload the app only after success.

The repair changes only function-body line endings. It does not call the financial function, execute a financial RPC, update a financial table, reset data, alter Auth, change ownership/grants/RLS/defaults/configuration, or require a new project. Function OID, ACLs, owner, comment and declaration metadata are checked before/after; default-expression comparison ignores parser source-position offsets only, retaining exact expression semantics. The original preflight and readiness hash predicates remain byte-for-byte unchanged.

## Local validation

`npm run test:forecast-source` runs against disposable PostgreSQL 17. It reproduces the supplied production hash and exactly seven TRUE/one FALSE preflight result, checks unchanged financial rows, forecast output, Auth users, authorization and function metadata after repair, verifies repeat no-op and rejection/rollback for an unreviewed source, then obtains eight TRUE from the unchanged preflight. It also executes migration 014 as server-side decoded CRLF SQL (so a client cannot silently strip the CR bytes) and checks eleven TRUE readiness results, upgrade sentinels and all 39 purchase-repayment assertions. Normal LF migration execution remains covered by `npm run test:repayments`. No uploaded diagnostic or financial data is committed to the repository.
