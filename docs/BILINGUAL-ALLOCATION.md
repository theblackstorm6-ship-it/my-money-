# Bilingual UI and salary allocation — version 3.3 / migration 009

The existing application, Supabase/Auth, GitHub branch, hosting and PWA configuration are retained. Nothing is deployed to Netlify. No real Notion import is performed.

## Update on Windows

1. Stop the dev server with **Ctrl+C**. Download the latest **feature/salary-first-credit-forecast** branch ZIP, extract it, and copy your existing private `.env.local` beside `package.json`. Keep your previous folder.
2. Migration 008 must already be complete. Do not rerun earlier migrations. For an unapplied 009, open a new SQL Editor query in the existing Supabase project and paste **all** of `supabase/checks/009-complete-transaction.sql`. Run it once with no text selected. Nothing needs editing. The final result must be **MIGRATION_009_COMMITTED**, `allocation_ready = true`.
3. Run `supabase/checks/payment-allocation-readiness.sql`: **six rows, all true**. If 009 was already installed, use this read-only check instead of rerunning it. Older version-specific 007/008 readiness scripts are not the checks for this new version. On an error, stop and share only the error text.
4. Open PowerShell in the extracted folder. Run `npm ci`, then `npm run dev`. Open the localhost URL printed by Vite. Keep the existing Supabase URL/public key and sign in with the same owner.
5. In Settings, choose Arabic or English, System/Light/Dark, and the default payment method. These nonfinancial preferences and navigation are remembered on this browser; financial data remains on Supabase.

## Cash, Debit and Credit

- **Cash**: money paid from a Cash account.
- **Debit card**: an immediate expense from a Bank account. It does not create a credit-card liability or installment schedule.
- **Bank transfer**: an immediate expense/payment from a Bank account.
- **Credit card**: the existing single-charge or installment flow, with its existing liability and repayment controls.
- **Split Cash / Debit**: one plan with a planned cash portion and debit remainder. Confirm the actual portions using separate Cash and Bank accounts. Both portions post atomically; neither survives a failed split request.

The old `visa` code remains a **single-payment CREDIT card charge**. Migration never guesses that historical Visa records were debit transactions. New channel metadata is separate from the established ledger method, preserving the existing financial logic. Historical bank-funded receipts use the Bank bucket unless Debit was explicitly recorded; the app does not guess the payment instrument. Legacy installments also support Cash/Debit/Bank planning for one month or forward, independently of their actual liability.

Edit payment channels for one month or from a selected month onward. Confirmed receipts retain their original channels; only the unpaid plan moves. Real credit debt must be corrected/reversed through its original transaction before changing its financial treatment.

## Salary Allocation

Home shows cash and debit totals planned, paid and still outstanding, plus bank repayments/transfers and projected unallocated salary. Expand a total to see its calculation. Values come from the server's owner-scoped salary snapshot, never invented account balances.

For 28,000 EGP income, 8,000 Cash and 6,000 Debit commitments, the unallocated projection is 14,000 EGP. Confirming either payment changes its outstanding portion without deducting the expense twice.

Smart Add → **Withdraw bank funds to cash** transfers real money from a Bank account to a Cash account. It does not create an expense, change the salary projection, or mark obligations as paid. You must have both account types. Credit-card cash advances remain a distinct credit operation with liability/fees.

Associations remain ordinary recurring contributions, with independently entered payout income. Existing cancellation, stopping, corrections and optional-card controls remain.

## Cleanup is separate

**No hosted cleanup has happened.** Follow [DECEMBER-CLEANUP.md](DECEMBER-CLEANUP.md) for the read-only preview. Inspect actual rows, verify a recoverable backup and explicitly approve the exact preview before any deletion. The guarded apply file refuses execution by default.

## Local test checklist

- Switch languages and reload; check RTL/LTR, forms, numbers, currency and dates. Choose System and Dark; dark background is neutral black.
- Create Cash and Bank accounts. Plan a cash item, a debit item and a split item. Confirm partial/full payments and inspect allocation details.
- Withdraw money Bank → Cash. Total assets and salary forecast must stay unchanged; expenses must remain unpaid until separately confirmed.
- Change an unpaid item's channel, cancel one month and stop a recurring series. Check December and future months without changing historical confirmations.
- Use credit single-charge/installments separately and verify repayments are not another expense.
- Export and verify a schema9 backup. Supported earlier backups remain readable. No real Notion imports are needed for this trial.

Hosted migration/backup/cleanup and your Windows/iPhone testing have not been verified by the development environment.
