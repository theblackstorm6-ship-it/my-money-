> Release 3.7.0 / migration 012 supersedes the account-selection step below: [current salary-planner guide](SALARY-PLANNER.md). Existing 011 posting/edit APIs remain compatible. New Cash/Debit payment forms activate after 012; no data reset.

# Credit card reliability — 3.6.0

## Confirmed root causes

- Purchase Edit opened the schedule-correction form and required a correction month tied to the selected salary month. Previously due amounts and actual payments impose legitimate backend protections, but the UI did not explain them or offer the correct alternative. A normal purchase could not edit its transaction date or category there.
- Delete on a correction tried to undo it through another schedule correction. Once payments/refunds/prior dues existed, this could legitimately fail and ask the user for accounting decisions. Historical correction rows now explicitly open the original transaction for a new correction.
- Card event load errors left the previous event list on screen, including after a card selection changed. The UI now clears failed/stale lists, scopes visible events to the selected card, shows loading, and offers Retry.
- React state alone did not synchronously exclude concurrent submissions. A committed operation followed by a refresh error also looked like a failed mutation. An immediate in-flight guard and explicit saved-but-refresh-failed handling address these separate cases; uncertain responses retain their idempotency key.
- The card overview did not distinguish a bank-issued statement from total debt or earlier app-calculated statements. Configured billing dates are not a bank statement or a minimum payment.

The old cancellation form already excluded the amount field. This audit does not claim that it required an amount. Its repeated confirmations and the separate correction-delete route were confusing.

## Workflow and safeguards

Purchase: amount, description, date (today), preselected card. Category and notes are optional. Installments additionally require a count and first date; only explicitly entered fees/total interest are charged. Credit advances retain their separate existing explicit-charge form, now preserving category too.

Edit a free-standing unpaid purchase: record a reversal and replacement atomically. Originals remain in history. For a protected purchase (statement, payment, linked budget receipt, or refund), a reduction records a refund, an increase records a correction, and metadata-only edits need no reposting. Paid/earlier dues and frozen statement amounts remain. Ordinary description/notes edits do not request rescheduling; a separate Edit unpaid installment schedule action changes only the count/date of eligible unpaid installments. A closed-statement transaction keeps its historical date. Opening-debt allocations cannot silently change principal; use their schedule or actual repayment.

Cancel explains whether it reverses an unprotected posting or records a refund for a protected purchase. Refunds credit the card, not cash. Terminating an installment plan requires explicit confirmation that the merchant/bank actually cancelled/refunded unpaid dues; it retains paid dues. Stopping a real debt does not forgive it. Early cash payment uses Pay Credit Card. Correction audit rows remain visible with Details and Open original.

Pay Credit Card accepts a full amount (default current debt) or a smaller actual amount and a funding account. It never marks planned payments paid. Above-debt payments require an explicit advanced opt-in and create a credit balance, not another expense. Same-key retries, including a response lost after commit, do not create another payment. Event fingerprints include schedules, related events, notes and statement state; stale edits must be reopened before saving.

The overview shows limit, available credit, outstanding debt, any credit balance, the manually recorded bank statement, its configured minimum, due date and next configured closing date. No minimum/rate/bank rule is inferred. Statements are observations, not expenses or extra budget requirements. Payments include existing legacy cash/bank transfers. Pre-close payment replacement identifiers remain associated with a frozen statement without changing its original bank amount. Post-close refunds/corrections affect current debt; the bank decides whether they adjust the historical bill. The label explicitly states that the statement remainder deducts recorded payments and asks users to confirm bank adjustments.

The existing salary ledger, allocation and notes APIs remain authoritative. The new command serializes per owner, validates ownership, checks stale state, delegates existing balanced posting, and verifies ledger/payment invariants in the same transaction. Invalid operations roll back all writes. App errors are translated; raw PostgreSQL messages are not displayed.

## Required migration and production ordering

There is no administrator connection to the hosted Supabase database in this environment. Hosted financial records have not been modified or reset.

1. Download a current JSON backup from Settings and keep it private.
2. In the **existing project**, SQL Editor → New query, paste the **entire** `supabase/migrations/202611210011_credit_workflow.sql` file, including BEGIN/COMMIT, and Run once. No placeholders or data-reset commands. This adds nullable category/bank-statement metadata and backward-compatible APIs; existing financial rows are not converted or deleted. Existing Auth, RLS ownership, integrations and connections remain.
3. Run `supabase/checks/credit-workflow-readiness.sql`. All **seven** checks should be true. If any fail, preserve the records and report the failed check; do not reset or rerun fragments.
4. Reopen the PWA while online.

Ideally apply 011 before enabling the enhanced frontend. Because the deployed branch auto-publishes, the frontend also supports the server on 010: it displays a migration notice and retains the old workflows until the server advertises version 11. The enhanced APIs/forms do not activate prematurely. Full hosted credit-workflow verification remains pending until 011 is applied and trialled there. A failed migration rolls back atomically; repeated installation is refused.

Version-11 JSON export/restore preserves new category and manual-statement metadata and all notes. Older supported backups remain readable; existing-row conflicts are rejected rather than overwritten.

## Verification

- Upgrade sentinel verifies that every original financial row, legacy statement result, note and Auth user is preserved.
- Disposable PostgreSQL: purchase/edit/cancel, protected correction and refund, statement/minimum/credit reconciliation, installment fees/rounding, termination after partial payment, full/partial payments, payment reversal, idempotency, stale rejection, rollback, authorization, balanced ledger, export/restore.
- Actual local PostgreSQL + PostgREST through the mobile UI: normal purchase/edit/cancel, closed statement correction/refund, full/partial payment, installments/edit/terminate, details, reload, and retry after a lost committed response. A separate synthetic owner keeps the existing whole-product regression independent.
- Unit tests cover bilingual error translation and no raw SQL exceptions; existing money/notes/backup tests stay in place. Mobile fixture tests cover RTL/LTR, font sizes, themes and PWA behavior. Chromium device emulation does not verify actual Safari/iPhone behavior.

Commands: `npm run test:credit`, `npm run test:notes`, `npm test`, `npm run typecheck`, `npm run test:e2e`, `npm run test:salary:live`, `npm run build`. All database tests use disposable containers; none connects to hosted Supabase.
