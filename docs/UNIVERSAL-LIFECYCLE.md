# Edit, delete, cancel and stop — migration 008

This update uses the existing Supabase project, owner, authentication and financial ledger. It does not deploy the app, change hosting, or import Notion records.

## Update your Windows copy

1. Download the **feature/salary-first-credit-forecast** branch ZIP from the private GitHub repository. Extract it and copy your existing private `.env.local` beside `package.json`. Keep your old folder until testing finishes.
2. Migration 007 must already be successful. If you have not applied it, follow [USER-TESTING-FIXES.md](USER-TESTING-FIXES.md) first. Do not rerun migrations 001–007.
3. In the existing Supabase project's SQL Editor, open a new query as `postgres`. Paste **all** of `supabase/checks/008-complete-transaction.sql` using Ctrl+A / Ctrl+C in Notepad. Nothing needs editing. Run the entire query with no text selected.
4. Continue only when the final result is **MIGRATION_008_COMMITTED** and **lifecycle_ready = true**. The package checks prerequisites, refuses repeat/partial application, verifies readiness, and checks that Auth, owner, transaction and ledger contents did not change. Any failure rolls the transaction back. Do not run selected fragments or bypass an error.
5. Run `supabase/checks/universal-lifecycle-readiness.sql` separately: **8 rows**, all true. Existing `salary-readiness.sql` and `application-readiness.sql` should still return 16 and 14 true rows. The older record-management readiness file is specific to version 007; use the new lifecycle check after 008.
6. Open PowerShell in the extracted application folder. Run `npm ci`, then `npm run dev`. Open the localhost address printed by Vite (usually http://localhost:5173) and sign in with your existing account.

If a migration returns an error, share its error text only. Do not share credentials, private backups or `.env.local`. No SQL under `supabase/tests` belongs in your hosted database. The migration is additive; no database reset or Auth reprovisioning is required. A private backup is still recommended; this development session has not verified your hosted backup or applied 008 for you.

## One rule for all financial records

- **Edit**: planned recurring income/expenses support **this month only** or **selected month forward**. Earlier months and confirmed journals remain. An estimate below the settled amount never silently removes confirmed money.
- **Delete**: accidentally created, unconfirmed planner series can be removed from all months. Confirmed records require a compensating reversal/correction; the API refuses destructive deletion. A deleted wish is hidden, while confirmed spending stays in history.
- **Cancel this month**: removes this month's unconfirmed remainder. Other months continue. Confirmed payments remain in that month's forecast as actual money.
- **Stop from this month**: removes every unconfirmed occurrence from the selected month forward, including a partially paid month's unpaid remainder. Earlier payments and already confirmed future payments remain. Stop does not create a financial journal.
- **Restore this month**: reactivates one occurrence without restarting the rest. **Undo stop** restarts the series; explicit single-month cancellations remain.
- Confirmed cash payment edits reverse the old journal and append the replacement atomically. Delete/cancel on payments creates a reversal. Card-linked payments open the original card purchase correction. A stopped item can still have a historical payment corrected.
- Credit card profiles can be edited or closed/deleted safely only after real debt and dependent future plans are resolved. Financial account/history rows remain for audit.
- Posted purchases/installments are real debt. Cancelling one unpaid installment or stopping the remaining plan requires an actual merchant/bank cancellation or refund, explicitly confirmed in the UI. The backend posts a corresponding adjustment/refund, preserves paid installments and earlier unpaid dues, and updates liability. Merely choosing not to pay cannot forgive a loan or opening card debt. Repayments/refunds use safe corrections or reversals.

## Savings associations

Use Smart Add → **مساهمة جمعية** as a shortcut for a normal recurring obligation. There is no separate association subsystem. Enter any payout independently as income, with its own date and amount. Stopping contributions does not automatically cancel, receive or change the payout.

Previously created associations are adapted into ordinary contribution obligations plus independent payout-income items. Existing journals are unchanged. Old API payments are mirrored by transaction identity so history and forecasts count them once. Existing finite contribution schedules retain their original end month. Historic association ledger classification is retained for audit; new contributions follow ordinary expense tracking.

## Short local trial

1. Create a recurring contribution, pay part of it, then stop it from the selected month. Its actual payment must remain; this and later unpaid amounts must disappear from forecasts.
2. Check the previous month. Edit one future month, then edit from another month forward. Verify earlier months stay unchanged.
3. Restore one stopped month. Check the following month is still stopped. Cancel that single month and verify its remainder returns to zero.
4. Enter the association payout as separate income. Confirm that stopping the contribution never changes it.
5. Create and delete an accidental unconfirmed item. Edit and reverse a confirmed payment; verify balances reconcile and the audit history remains.
6. Approve a wish, partially pay it, edit it and cancel/delete it. Only the unpaid forecast amount should disappear.
7. Where appropriate for test data, record a card installment, repay part, and record an actual cancellation/refund for one due or all future unpaid dues. Paid history and real liability must reconcile.
8. Export a backup and use its local verification function. App backups are schema 8; versions 5–7 remain supported without overwriting conflicts. Auth is managed by Supabase and is not part of the app JSON export.

Reports use the same managed planner for expected totals and salary Safe to Spend. Cashflow starts from actual ledger cash and projects unpaid receipts/commitments on their due months, with older unpaid costs included once in the first month. It does not subtract confirmed payments again. Unconfigured card debt makes the projected cash balance unavailable until reviewed. Actual accounting expenses differ from salary commitments because card repayments are transfers.
