# Local user-testing fixes — migration 007

These changes extend the existing feature branch. Supabase project/Auth/owner, public environment settings, GitHub history, PWA and hosting configuration are unchanged. No hosted migration, data cleanup, Notion import or deployment was performed by this session.

## Apply and run on Windows

1. Stop the old dev server with Ctrl+C. Download the latest **feature/salary-first-credit-forecast** branch ZIP. Keep your existing `.env.local` beside the updated `package.json`.
2. Migration **006 must already be complete**. Do not run 006 again. In the existing Supabase SQL Editor, open a new query and paste the entire contents of **`supabase/checks/007-complete-transaction.sql`** from Notepad (Ctrl+A/Ctrl+C). It includes the unchanged original 007 source, prerequisite checks, one transaction, Auth/owner fingerprint comparison and readiness checks before COMMIT. Do not select/run fragments.
3. Expect `MIGRATION_007_COMMITTED` and `management_ready = true`. If an error appears, stop and share it; do not reset the database or retry isolated fragments.
4. Run `supabase/checks/record-management-readiness.sql` separately: **5 rows, all true**. The original salary/application readiness scripts remain valid (16 + 14 true rows).
5. In PowerShell in the updated project folder, run `npm.cmd ci`, then `npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort`. Open `http://localhost:5173/`, sign in with the same owner, and hard-refresh if needed. Do not clear all browser storage or replace authentication settings.

No database password, service-role key or hosting account is needed in the app. See [WINDOWS-LOCAL.md](WINDOWS-LOCAL.md) for initial setup.

## Investigate the reported 28,000 → 32,000 income

The hosted financial rows are not accessible to this implementation session. No claim is made that the extra 4,000 is a bonus, duplicate or import. No salary was hardcoded and no legitimate source was silently removed.

A verified UI issue was that Home labelled `effective_income_minor` (income after actual receipt confirmation) as expected income. Home now shows the original expected total and the after-confirmation total separately.

To identify the actual stored source of your difference, use **`supabase/checks/diagnose-income.sql`** in the existing Supabase SQL Editor as postgres. It works with either 006 or 007. Change the single `DATE '2026-12-01'` line if the app's selected month is different, then run the entire file. It reads records with a statement-local owner context (automatically cleared at statement completion) and returns:

- Every active monthly income source and its expected/confirmed/effective EGP values.
- Each source's reference, recurrence, original base, legacy/import origin and month.
- Separate receivable/association collection schedules that the earlier forecast includes as cash inflows.
- API expected versus after-confirmation totals.
- Stored income rule versions and the selected month's overrides.

Only the `income_component` and `other_collection` rows contribute to the expected API total; stored-history rows are explanatory and must not be summed again. No password, token or Auth user UUID is returned. The query does not change balances, users, permissions or financial records. Share its result privately for diagnosis; do not commit financial exports.

The new **الدخل والراتب** page also exposes the live server breakdown, with each source and month. It separates base salary, month adjustments, bonuses/incentives, additional income and other collections. The backend verifies that these components reconcile to the expected total. Actual receipts remain a separate figure. Existing unrelated same-title income sources are not automatically treated as duplicates or deleted.

## Verify each management flow

- **Home → الدخل والراتب:** inspect the breakdown and salary/rule/override history. Add recurring additional income through Smart Add. Confirm actual income, then use **تعديل التأكيد** to correct it atomically with a reversal/new receipt. Deleting confirmed estimates is blocked until their receipt is reversed.
- **Budget:** income is managed separately. Every unpaid obligation/purchase has Edit, Delete this month and (if recurring) Cancel from this month. Future cancellation preserves earlier months. Paid expenses have correction/reversal actions. Confirm destructive prompts and check that totals refresh immediately.
- **Wishlist:** Edit or Delete a draft. Deleting an approved unpaid wish unapproves its plan atomically. Confirmed purchases/payments must be reversed before deleting their wish.
- **Cards:** zero cards is valid; the app does not create defaults. When there are no cards or card commitments, irrelevant Home card metrics are omitted. Smart Add offers card payment fields/operations only when a configured card exists; Add Card remains optional.
- **Settings:** hide Cards from navigation. The income shortcut replaces its slot and central Add stays centered. Restore visibility from the same setting. Hiding does not erase actual debt or remove repayments from the forecast. Review legacy card accounts, their ledger/opening balances and origin dates before deciding what to remove.
- **Card transactions:** edit purchases/installment schedules through correction; edit advances, refunds and repayments through atomic reversal/replacement; cancel mistaken entries through a reversal. Paid and earlier installment portions cannot be rewritten. Dependent refunds must be reversed before cancelling the purchase.
- **Close/delete a card:** a zero-balance card without outstanding dues, unpaid future plans or draft wishes can be archived from the active interface. Its journal history remains. A debt, issuer credit or unpaid installment blocks closure and explains what must be settled. Archived cards can be restored in Settings. Closing a paid card does not erase its historical month's commitments.
- **Older standalone cash entries:** Settings → accounts/history exposes correction/cancellation for independent income, expenses and transfers. Linked payments must be corrected from their originating income/budget/card record, avoiding duplicate reversals. Reversed journals remain visibly labelled.
- **Older contracts/installments:** Settings exposes Edit/Cancel. Active payments or a card mapping block origin changes until reversed/unlinked. An unconfirmed contract correction reverses its old origin and creates a replacement schedule atomically; cancelled contracts cannot be paid through the old API.

“Delete” for a planned item/wish means removal from active planning. Confirmed financial rows are never hard-deleted. Card/account/contract audit history remains; this is deliberate protection against orphaned schedules and incorrect balances.

## Backups and limits

Exports now use schema **7** so older servers cannot silently ignore archive/deletion state. The updated app/server restores versions 5, 6 and 7 with the same owner, checksum validation, preview and append-only conflict handling. A fresh version 7 restore is regression-tested with hidden preferences, deleted wishes and cancelled contracts. This does not replace an administrative PostgreSQL/Auth backup.

Destructive actions require confirmation. Backend mutations retain owner checks, user serialization and idempotency. Failed replacements roll back the reversal as well. No financial data is logged or put in localStorage as its source of truth.

Physical Windows owner testing of these fixes remains your next step. The automated browser uses an iPhone-sized Chromium viewport and actual local PostgreSQL/PostgREST with synthetic login; it is not a claim of hosted Auth or Safari/iPhone validation. Hosting selection/installation remains deferred.
