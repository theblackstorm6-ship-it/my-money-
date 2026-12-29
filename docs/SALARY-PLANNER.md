# Salary and obligations planner — migration 012

My Money plans salary, obligations and card dues. Cash and Debit describe payment methods, not manually maintained wallet assets. Credit purchases still create card liabilities; repayments settle that liability once.

## Hosted database: manual action required

No hosted SQL was executed by the implementation tools. Keep the existing project and Auth. Before schema changes, keep a current recoverable database backup in your own secure storage.

1. In the existing Supabase SQL Editor, run this **read-only** prerequisite query:

```sql
select
 to_regprocedure('public.credit_workflow_command(uuid,text,jsonb)') is not null as migration_011_installed,
 to_regprocedure('public.planner_clearing(text)') is not null as migration_012_installed;
```

2. If 011 is false, apply the **complete** `supabase/migrations/202611210011_credit_workflow.sql` first. If true, do not rerun it.
3. If 012 is false, open **the entire** `supabase/migrations/202611210012_salary_planner_simplification.sql`, copy from its first comment through its final `commit;`, and run once. It is one guarded transaction. If already true, do not rerun it. If an error appears, stop and share the error text, without credentials.
4. Run **the entire** `supabase/checks/planner-readiness.sql`. All seven `passed` results must be true. This is read-only.
5. Reopen the app and accept its update. Test a small real entry only when ready; do not create artificial funding accounts or transfers. The new account-free payment UI activates only when the hosted snapshot reports version 12. Before 012, existing account-selected APIs and payment forms remain available with an upgrade notice; no fabricated records are used.

The SQL file in step 3 is the exact separately supplied migration, with no placeholders. It does not reset, delete or update existing financial rows, Auth, authorization, integrations or RLS. Nullable method/date columns preserve old rows. Two internal **non-asset** settlement accounts may be created lazily when the user confirms an actual Cash/Debit payment or receipt; no opening balances or funding transfers are created. They are excluded from the existing asset-balance view. Each confirmed financial event has a balanced journal, backend ownership checks and transactional idempotency. Existing account-selected APIs remain supported.

## User workflows

- Smart Add and Settings no longer offer bank/cash account creation, wallet management, transfers or reconciliation. Existing journal history remains available read-only. Existing legacy contract management remains for compatibility.
- New obligations and wishlist plans use Cash, Debit or Credit; installment scheduling is an explicit option for Credit. Historical Bank/Split allocations retain a visibly marked legacy option when editing; they are not silently rewritten.
- Card repayment: card, amount, actual date (today by default), Debit by default or Cash, and optional notes. There is no source account selector. Corrections reverse and replace when necessary.
- Monthly allocations show Cash, Debit and Credit dues separately. Any old Bank allocation is explicitly marked legacy. Totals retain existing salary-forecast rules and count card commitments once. A repayment appears once in the actual payment month's settlements, while its allocation to due months remains part of the card schedule. This presentation distinction does not rewrite historical records.
- Calendar fields use the system date picker (native on iPhone), with selected weekday/date shown in the current language. Recurring billing days and cross-month offsets derive from chosen dates. An unchanged clamped February date retains its original recurring day. Days 29–31 clamp to month end; no weekend rules are assumed.
- Financial description fields use contextual names and disable address-style autocomplete. Browser/keyboard autofill remains under iOS control; actual-device validation is still required.

## Validation and limits

Automated PostgreSQL fixtures verify old-row/Auth preservation, balanced journals, old APIs, card statement payments, correction/reversal, idempotency, failed-request rollback, method-based obligation payments and backup round trips. Browser tests use local PostgreSQL/PostgREST and Chromium iPhone-size emulation, not hosted financial data. Unit tests cover leap years, month-end clamping and year-crossing offsets.

No iPhone hardware or hosted Supabase migration execution is claimed. iOS determines the exact calendar picker UI. Existing Cloudflare/GitHub/Supabase configuration is unchanged.
