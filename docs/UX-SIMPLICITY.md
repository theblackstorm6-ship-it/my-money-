# Release 3.10.1 — simpler salary and obligations planner

This is progressive disclosure over the existing application. No database migration, financial record mutation, Supabase/Auth/configuration change or financial formula change is included.

## Screen audit

| Screen | Primary information/actions | Optional details retained |
| --- | --- | --- |
| Home | Income used in this month's plan, actual receipt status, total monthly commitments, income after commitments, one next unpaid commitment | Full monthly review, Cash/Debit/Credit breakdown, paid totals, buffer/safe amount, overdue list and salary adjustment |
| Budget | Icon/name, amount, due date/method, explicit status, Pay and Edit | Delete/cancel/stop/resume, legacy contracts, scheduled card dues and their per-item repayment action |
| Cards | Compact card-name selector; total debt, remaining planned credit this month, next due date; purchase/installment remaining amount, due date, status and Repay | Original purchase date/amount, gross due and paid amounts, purchase edit/refund/notes, bank statement/limit/available credit, future-installment totals, card-level repayment, settings and dated operation/audit history |
| Income | Income sources with amount, date, receipt/edit actions and saved notes | Income breakdown, original plans, receipt history and changes |
| Wishlist | Name, amount, payment method, schedule and Edit | Forecast simulation, cancellation/deletion, cancelled items and restoration |
| Smart Add | Relevant name, amount, method and date; installment count/first due only for installments; Save stays primary | Templates, icon search, recurrence/classification, custom override policy, optional category and notes. Existing notes open for editing where present |
| Per-item repayment | Selected item, one editable payment amount, Cash/Debit and date; concise preview and explicit real-payment confirmation | Additional purchases and their individual amounts, using an already-recorded repayment, notes and card debt after payment |
| Settings | Appearance, language, text size, standalone accessibility controls, sign out, backup and reviewed restore | Payment default, card visibility/review/archive/restore, old contracts/journals, browser forecast review, CSV and reviewed import tools |

Native `<details>/<summary>` controls keep optional content keyboard/VoiceOver accessible and mounted. Closing details does not discard form state or omit fields from FormData. Destructive-action confirmations, recurring scope selection, server previews/concurrency tokens and actual-payment confirmation remain intact. Financial backend commands and validations are unchanged.

Empty notes render no primary container or Add Note prompt. Existing notes retain multiline RTL/LTR text, two-line preview, expand/collapse and editing. Every normal edit/create form retains optional notes; credit items have a Notes action within their details, and legacy schedule/statement tools retain their notes actions where needed.

The home summary uses the backend's `effective_income_minor` and `remaining_minor`. Expected, partially received and confirmed labels describe the source rather than substituting a client balance. Total commitments use the existing `reviewSummary` definition. The next-payment presentation excludes income receipts, cancelled/closed items and already-paid items; this is a display-only correction to the old upcoming list, not a change to the forecast.

## Credit metric reconciliation: what is verified

Source inspection confirms distinct existing definitions:

- Home commitments include backend `essential_minor + optional_minor + card_commitment_minor` (scheduled credit, not only unpaid credit).
- The former collapsed Credit allocation header used `card_outstanding_minor` (remaining planned dues). Its gross total used `card_commitment_minor`. The old labels made this distinction hard to notice.
- The new selected-card primary month amount is the sum of the already-computed `remaining_minor` rows in `data.credit_dues` for that card. Its label explicitly says remaining planned this month. The separate total debt is the current backend card balance, across all months.
- Scheduled/allocated/remaining/actually-paid reconciliation and the bank's statement amounts stay available in optional details. Actual payments follow payment dates; allocations follow due months. These must not be treated as the same metric.

The synthetic PostgreSQL example previously demonstrated `5,077.33 - 4,923.33 = 154.00` allocated to a month's dues and `21,770 + 5,077.33 = 26,847.33`. **That is not verification of the owner's observed production figures.** No authenticated production financial data is accessible in this session, and no live financial RPC was called. A duplicate bank record, classification issue, changed schedule, selected-month mismatch or an older cached UI cannot be ruled out from source code or the numbers alone. No record is corrected/reclassified on that assumption.

For the original December 2026 comparison, the existing [read-only reconciliation SQL](../supabase/checks/credit-reconciliation-december-2026.sql) returns the actual owner-scoped snapshot totals and due breakdown. It requires a single authorized owner, uses a read-only transaction and does not record a payment. Confirm that its month is the month being compared; keep results private. A current snapshot cannot reconstruct a previously observed screen after its underlying records changed. The exact production EGP 154 cause remains unverified until that evidence is available.

## Validation

- Unit tests cover the existing commitment definition, excluding income/paid/cancelled entries from upcoming obligations, and snapshot immutability.
- Browser contracts verify the compact home, hidden defaults, primary Save/date fields, readable per-item amount, optional financial tools, saved notes, disclosures, AR/EN, Light/Dark and 320px Extra Large layouts. Layout screenshots use synthetic fixtures only.
- Local PostgreSQL/PostgREST browser scenarios exercise real create/edit/pay obligations, all recurring scopes, credit purchase/edit/refund/correction, partial/full/bulk and single-installment repayment, recorded-payment reuse, lost-response retry, reload, notes and language/text-size behavior. Only Auth identity is synthetic.
- Existing PostgreSQL credit and repayment suites verify ledger integrity and financial reconciliation. No backend code or migration is changed by this release.

Physical iPhone/Safari acceptance and the owner's exact production financial reconciliation remain manual. Cloudflare public-shell/build verification is separate from authenticated financial validation.
