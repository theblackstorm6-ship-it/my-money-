# Phases 2–5 implementation and acceptance

The existing Phase 1 database, auth allowlist, ledger and repository are retained. Apply new migrations in timestamp order; never rerun/reset the foundation on an existing project. The user confirmed that the original PRD lives in ChatGPT and instructed us to use the supplied phase requirements as the current scope, without further searching. This file records assumptions and measured progress, not a claim of full PRD conformance.

## Sequence

1. Phase 2: recurring monthly requirements, direct/tracked/funded budgets, partial payment, overdue visibility, rollover, purchases/priorities; database and UI tests before Phase 3.
2. Phase 3: statement snapshots and repayments, debts/receivables, installments, associations with journal semantics that avoid expense/repayment duplication; test before Phase 4.
3. Phase 4: server-derived balances, outstanding amounts, safe-to-spend, monthly expected/actual and forecasts; test before Phase 5.
4. Phase 5: Notion read-only extraction -> reviewed staging -> explicit commit; exports/backups; RTL flows and regression tests.

## Assumptions to verify against full PRD

Amounts are EGP minor units. Direct and tracked budgets recognize expense only when spending is posted. Funded envelopes reserve existing cash without recognizing expense; spending recognizes expense and consumes the reserve. Unpaid direct obligations stay overdue in their original month. Rollover creates the next recurring occurrence once, carries unspent tracked/funded envelope capacity, and does not duplicate old unpaid debt. Credit purchases recognize expense once; repayment is a transfer. Loan principal and association contributions/payouts are balance-sheet movements, not income/expense. Installment purchases recognize expense/principal at origination; principal payments are not expenses. Forecasts are assumptions, not confirmed balances.

## External access

GitHub push is authorized to the existing private repository `theblackstorm6-ship-it/my-money-`. No hosted Supabase administrative connection is available here; migrations and tests run on disposable local PostgreSQL, and applying new migrations to the existing hosted project remains an operator step. Notion Monthly supplies was discovered read-only; no source pages will be modified. Real financial Notion data must not be committed to GitHub.

## Completed implementation sequence

- Phase 2: database/RTL module implemented; ledger regressions, planner invariants, unit/type/build and browser navigation checks passed before Phase 3; commit d94ba4c.
- Phase 3: obligation/statement/schedule semantics and UI implemented; financial, rollback, ownership and browser regressions passed before Phase 4; commit 3f2b93f.
- Phase 4: server-side reports/forecast and dashboard implemented; exact financial outputs and browser regressions passed before Phase 5; commit e18cd43.
- Phase 5: reviewed import pipeline, backup/restore, persistent opaque request recovery and expanded UI tests implemented; final evidence is in VALIDATION.md.

The user clarified that the ChatGPT phase list is the scope and requested `docs/PRD.md`; that document supersedes the earlier need to find a separate source PRD. No unprovided decisions are represented as approved.
