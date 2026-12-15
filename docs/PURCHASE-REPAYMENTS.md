# Per-purchase credit repayments — release 3.10.0

This is the existing salary planner, not bank connectivity. Confirm a repayment only after paying your bank. Nothing is sent to a bank by My Money.

## Safe manual database update

No hosted administrator credentials were available during implementation. Migration 014 has **not** been applied to production by this work. No hosted financial balances were inspected.

1. Keep a current private PostgreSQL backup and the regular application export. Do not put backups or secrets in Git/chat.
2. In the existing Supabase SQL Editor, run **the complete** [`purchase-repayments-preflight.sql`](../supabase/checks/purchase-repayments-preflight.sql). All eight rows must be true. If 014 is already installed, do not rerun the migration; run readiness instead. If 013 is missing, follow the existing recurring-edit migration guide first. A failed consistency check requires investigation, not data deletion.
   If only `approved_forecast_engine` is false, do not apply 014 or change the hash. The exact production Windows CRLF variant has a [guarded formatting-only repair](MIGRATION-014-LINE-ENDINGS.md); other differences still require review.
3. Review and execute the complete [`202612050014_purchase_repayments.sql`](../supabase/migrations/202612050014_purchase_repayments.sql), from `BEGIN` through `COMMIT`, in one SQL Editor execution. It adds nullable metadata, database guards and owner-scoped RPCs; it does not reset, delete, backfill financial history, replace Auth, or rewrite statement amounts. Repeat application is refused. An exact source fingerprint also refuses to overwrite an unexpectedly customized forecast engine. No placeholder editing is needed.
4. Run [`purchase-repayments-readiness.sql`](../supabase/checks/purchase-repayments-readiness.sql). All eleven rows must be true.
5. Reload the installed app. Per-item repayment controls activate only when the database advertises version 14. The old repayment flow remains available before 014, so the frontend can safely deploy first; apply 014 before testing the new flow. Older already-open app clients remain compatible with the additive schema.

Do not run reset/cleanup SQL. The regular backup/export/append-only restore paths remain supported, including older backups. New exports are schema 14; application exports contain no Auth passwords.

## Actual root causes

- The primary payment flow started with the card's whole outstanding balance. The backend assigned actual payments automatically to oldest dues (FIFO); the user could not choose which purchase they intended to settle.
- History was always expanded, mixed purchases/repayments/refunds/corrections, and showed only `event_date`. Its existing query already sorted by `created_at DESC, id ASC`; displaying the financial date made that order appear inconsistent, especially for backdated entries. It had no effective-date alternative or filter-before-pagination. The new history query explicitly uses `created_at DESC, id DESC`, or effective date then creation time and ID, and displays both clocks in Africa/Cairo.
- Edits could change a protected event's financial date in place, without a separate retained purchase date or a uniform metadata correction audit. From 014 onward, the originally recorded purchase date is retained, creation time is immutable, actual modifications receive `updated_at`, and edits produce a zero-posting correction audit. Unpaid financial edits still use the existing reversal/replacement workflow. Earlier pre-014 edits cannot be reconstructed: no historical timestamp or original date is invented.
- The old issuer-credit forecast pool also included actual unallocated repayments. It could incorrectly reduce scheduled expenses when money was merely awaiting allocation. The pool now excludes unallocated repayments, and a dedicated PostgreSQL test verifies unchanged salary availability and planned obligations.
- Allocation's collapsed Credit summary showed **remaining** while planned totals used **gross scheduled** credit obligations. The two figures had similar labels. Now the dashboard explicitly separates scheduled, allocated-to-dues, remaining planned, actual payments by payment month, total card debt and unallocated payments.

## The EGP 154 example

The exact supplied numbers are reproduced in an isolated PostgreSQL fixture:

- 5,077.33 scheduled = 154.00 allocated to that month's dues + 4,923.33 remaining.
- 21,770.00 direct obligations + 5,077.33 scheduled credit = 26,847.33 total planned.

This demonstrates a valid reconciliation under the actual snapshot formulas; it **does not prove** what happened in production. Allocations to a month's dues may have been paid in another month. Issuer credits/refunds reduce eligible scheduled amounts using existing backend rules. Actual repayments dated in this month are independently summed once per real repayment. The bank's user-entered statement closing amount remains a separate immutable historical reference; its remaining amount follows the existing statement-payment rules, not purchase selection.

For private confirmation, run the read-only [`credit-reconciliation-december-2026.sql`](../supabase/checks/credit-reconciliation-december-2026.sql) after 014. It uses the single authorized owner, a read-only transaction and the exact snapshot; it refuses ambiguous ownership. It returns integer minor units and the due-level breakdown. Keep results private. For another month, use the dashboard's month selection.

## Accounting and correction rules

- A new confirmed repayment uses the existing atomic backend to post **one** actual card repayment and balanced journal, with Debit default or Cash. No bank account setup is required. The new command replaces only this brand-new payment's temporary FIFO applications with the user's explicit choices, within the same transaction.
- `credit_applications.kind='payment'` records internal allocation only. It never posts another financial transaction. One payment may cover many dues; one due may receive many payments. A deferred PostgreSQL constraint enforces owner/card consistency, payment totals and due caps across legacy APIs and restore as well as the new command.
- Unallocated money is explicit. It offsets actual card debt immediately, without silently discounting planned salary expenses or marking any purchase paid. Remaining planned dues continue to use explicit allocations; unassigned money is shown separately until allocated. True issuer refunds/credits continue through the existing forecast rules. A user may later allocate that recorded payment's available remainder; this posts **no** new bank repayment and adds a metadata audit entry.
- A default new-payment amount never exceeds the backend-reported card debt. If debt is already zero but a recorded payment is unallocated, the per-item form explicitly selects that recorded payment for allocation; the preview says no new payment will be recorded.
- An installment button preselects only that installment's due ID and outstanding amount. No future installment is automatically selected. Upcoming dues remain visible with their dates and independent status. Settling future dues is possible only through explicit selection.
- Refunds, interest, fees, closed statements, journal reversals and monthly-plan deduplication continue through existing backend rules. Allocation never rewrites a closed statement. A new per-item repayment cannot predate the purchase; an already-recorded card prepayment can be explicitly allocated to a later purchase, retaining its genuine payment date and closed-statement treatment.
- An allocated payment's financial amount/date/method cannot be edited into a silent FIFO redistribution. To correct it, explicitly reverse that payment in history, then record the correct repayment and review its allocations again. Metadata/notes remain editable. This protects historical purchase settlement decisions.
- Owner locks serialize mutations. Preview tokens detect changed balances/dues. Idempotency keys prevent duplicate financial posting after lost replies. Reloads read Supabase; no financial payload is stored in browser preferences.

## Validation

`npm run test:repayments` uses disposable **PostgreSQL 17**, with historical upgrade sentinels, full/partial/bulk/multiple repayments, installments/fees, unallocated payments, existing-payment allocation, overpayment and duplicate-due rejection, stale previews, transaction rollback, database aggregate constraints, closed statements/refunds, timestamps, audit corrections, owner isolation, backup/restore and the exact synthetic 154 reconciliation. It never targets hosted Supabase.

`npm run test:salary:live` adds a real PostgreSQL/PostgREST browser scenario for item buttons, default amounts/methods, partial and bulk repayments, single installment selection, unallocated money, lost-response retry, reload persistence, history collapse/filter/sort, Arabic/English, 320px width and Extra Large text. Authentication alone is synthetic. Chromium iPhone emulation is not physical iPhone/Safari verification.

Regular unit, notes, credit, recurring, foundation, lifecycle, PWA/browser and build checks remain required in CI. Old December-cleanup fixtures explicitly date their synthetic November opening transactions; wall-clock December no longer incorrectly makes those fixture transactions eligible for preservation. No production cleanup behavior is changed.
