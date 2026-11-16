# My Money — implemented requirements and design decisions

Version: application 2.0.0. Scope: the user's Phase 1 requirements and subsequent Phases 2–5 list in this conversation. The user confirmed that the original approved PRD was created in ChatGPT, and instructed us to use that phase list as the current scope. Unprovided details below are implementation choices requiring review, **not additional approved requirements**.

## Product constraints

Private single-user Arabic RTL PWA; EGP; Africa/Cairo calendar boundaries; integer minor-unit financial storage; React/TypeScript/Vite/Tailwind; Supabase Auth and PostgreSQL. Existing authorization allowlist and owner RLS are preserved. Financial journals are balanced, append-only through client permissions, and posted atomically by backend RPCs. New schemas use incremental migrations; no production reset, deletion, auth replacement or browser-only financial database is introduced.

## Phase 1 retained

Cash, Bank and credit-card accounts; opening balances; income, expenses and transfers; server-derived balances and history; light/dark themes; five-tab shell and Settings; PWA shell caching excludes financial APIs. All original ledger tests continue running before the new migration tests. An existing committed owner/account/journal sentinel is checked after each upgrade to verify preservation of Phase 1 data.

## Phase 2 — monthly planner and hybrid budgets

Implemented in `plan_items`, `plan_events`, `plan_balances`, `plan_command` and the Planner UI.

- Monthly requirements, expected income, planned purchases, due dates and three priority levels.
- Direct Expense: payments recognize expense; unpaid amounts remain dated obligations.
- Tracked Envelope: individual expenses reduce the tracked budget; no money is moved merely by allocating a budget.
- Funded Envelope: funding reserves existing cash without an expense or artificial account transfer. Spending posts a real expense and consumes the reserve; funds can be released explicitly.
- Partial payments/receipts, remaining amounts, explicit close action and all-month overdue display.
- Explicit monthly rollover creates one next occurrence per prior item, clamps due days to month end, and keeps the recurring base separate from carried capacity.
- Tracked capacity carries forward; funded envelopes transfer only their unspent funded reserve. Old direct arrears remain in the original month. Rollover does not fabricate a payment or duplicate reserve.
- Backend checks amount limits, budget overpayment/overfunding, reserve availability and ownership; idempotency and per-user serialization apply.

Database tests cover partial payments, funding versus expense recognition, reserve preservation, duplicate rollover, recurrence not compounding surplus, overdue obligations, tracked purchases/priorities, overfunding and unauthorized access. Mobile browser tests exercise create/fund/spend controls using isolated HTTP fixtures.

## Phase 3 — financial obligations

Implemented in `obligations`, `payment_schedules`, `obligation_payments`, `card_statements`, their balance views, `obligation_command` and Accounts → obligations UI.

- Credit purchases/fees use the existing Expense form with a card as source. Card repayment uses cash/bank → card transfer, reducing liability without another expense.
- Non-overlapping statement periods capture a ledger-derived closing balance. Payments already included in closing are excluded from later-payment deductions, including same-day snapshot/payment cases.
- Debt borrowing/lending and principal repayment/collection move between cash and dedicated liability/receivable accounts, without inflating income/expense.
- Existing principal balances offset equity; they do not fabricate a new cash receipt, loan advance or historic expense.
- Installment purchases recognize the total agreed expense/liability at origination; schedules divide the total exactly into integer amounts, with any remainder on the final installment. Repayment reduces principal only.
- Associations (الجمعيات) have monthly contribution schedules and one nominated payout period. Contributions/payouts move through a dedicated balance-sheet account. An early payout produces a negative position representing remaining contribution liability.
- Partial settlement, due/overdue schedules, overpayment prevention, independent owner RLS and atomic origination + schedule creation.

Database tests cover debts, receivables, installment rounding/month ends, expense recognition once, association positions, card purchases/repayments/statements, rollback and RLS. Browser contract tests exercise obligation creation/partial settlement and card controls.

## Phase 4 — dashboard and reports

`finance_report` calculates all financial totals in PostgreSQL and returns exact text minor units. Browser display uses bigint; client totals never become ledger state.

- Current cash, card liabilities, personal/installment principal, receivables, association net position and net worth. Positive card issuer credits are included as assets in net worth, but not as liquid cash in Safe to Spend.
- Safe to Spend = current cash − full outstanding card liability − all funded reserves − unfunded priority 1/2 requirements/purchases due by current month end − unpaid principal/contribution schedules due by current month end. Expected income is not confirmed available cash. Negative values are shown rather than clamped away.
- Selected-month expected versus actual income/expense and accounting surplus/deficit. Actual expense comes from expense ledger entries, so loan proceeds, envelope funding, principal repayments and association flows are excluded.
- Six-month UI cash forecasts include remaining planned income/expense, principal/association schedules, and the latest ungenerated recurring base. All current card liability is conservatively assigned to the first forecast month. Forecasts are labeled assumptions rather than balances.
- Daily recognized income/expense and paginated monthly journal details. Aggregates cover the entire database period, independent of the 100-row detail page.
- Current balances are explicitly dated separately from historical selected-month results. Views refresh after confirmed financial mutations without discarding open module state.

Database tests verify exact safe-to-spend components, net worth, principal exclusion, surplus, recurrence forecasts, pagination and authorization.

## Phase 5 — imports, backups and completion

- Notion access was read-only. The active Monthly Supplies saved view yielded 14 candidates; no pagination remained. Real source data is stored only in a private workspace review artifact outside the Git repository.
- Settings accepts a versioned review JSON file. Each row starts unselected. The user can correct title, EGP amount, month, due date, type, mode, priority and recurrence, and must explicitly acknowledge review.
- A reviewed batch is persisted separately from plans; a second explicit Apply action creates only planning records. Source-row/month keys prevent duplicates. Changed mappings of an already-imported source fail atomically instead of silently overwriting it. Importing does not manufacture historic financial journals, balances, payments or credit liabilities.
- Full owner-scoped JSON export includes all domain tables, immutable IDs and schema version, with SHA-256 integrity verification. CSV transaction export quotes content and neutralizes spreadsheet formula injection.
- Restore preview checks version, checksum and owner. The server independently checks SHA-256 and ownership, then appends missing records atomically; existing differing IDs cause a conflict and nothing is overwritten/deleted. Journal/schedule/envelope/domain integrity is checked. Auth users, allowlists, passwords and login sessions are never restored/exported.
- Durable uncertain-request recovery stores only an opaque request UUID/RPC name locally. On reopen, the server serializes resolution with financial writes: committed requests are confirmed; uncommitted keys are tombstoned, so late requests cannot subsequently post. New operations are blocked until the pending key is resolved. No financial payload is persisted in browser storage by this recovery mechanism.
- New screens retain RTL, mobile tables, accessible labels, light/dark styling, error/loading/empty states and offline write prevention. Automated tests include complete module form paths and recovery after a dropped committed response.

## External completion gates

The code path for Notion review/apply is implemented and tested with synthetic records. **The 14 real Notion candidates have not been reviewed/applied to hosted Supabase.** Their formula-derived Total Value and currency semantics were not resolvable through the available connector. Candidate Sale Price is explicitly provisional, not silently assumed authoritative. Cash/Visa status is preserved as a review hint, not converted into duplicate expenses/debts.

New migrations have been tested locally; there is no administrative connection to apply them to the existing hosted Supabase project here. Hosted Auth/PostgREST integration and real-device behavior remain unverified. No deployment/hosting/domain/iPhone-installation work is part of this development task.

## Decisions requiring owner review

1. Safe-to-spend horizon and priority policy: currently month end, priorities 1/2, all card balances due conservatively now; no expected income counted as spendable.
2. Funded envelopes reserve global cash rather than a dedicated physical cash/bank account. Legacy ordinary spending can reduce cash beneath reserved totals; the app reports the resulting negative availability instead of preventing truthful bookkeeping. Overdrafts are permitted in ordinary asset accounts.
3. Direct/tracked/funded payments cannot exceed their plan target. Whether to allow overspending, and how to treat unfunded target amounts on funded-envelope rollover, needs an explicit policy.
4. Recurrence creation is an explicit rollover action; there is no scheduled background job. Closing a recurring item stops its future projection/rollover. A skipped month is not silently backfilled.
5. Installment totals include any agreed fees at origination; there is no separate amortized interest model. Association payout equals total contributions, with no fee/default/early-exit model.
6. Card statements are ledger snapshots, not imported bank statements or a bank reconciliation service. Bank reconciliation, refunds/reversal classification and dispute handling require further decisions.
7. Before importing Notion: confirm EGP, Sale Price versus Total Value/quantity, which Visa entries represent existing card liability, whether completed historical rows should be brought in, and recurrence/category mappings. Do not import the same economic event both as a planned cash expense and an independent financed obligation without reconciling the plan.
8. Backup restoration is same-Auth-UUID, same-schema, append-only; it intentionally does not overwrite a changed live plan or migrate ownership to a new Auth UUID. Backup files contain private plaintext financial data.

These decisions are surfaced for review; this document does not claim conformance to unprovided details of the original ChatGPT PRD.
