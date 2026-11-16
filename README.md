# My Money

Private Arabic RTL personal finance PWA. EGP integer minor units, Africa/Cairo dates, Supabase Auth/RLS, atomic double-entry PostgreSQL ledger. This is the existing application with sequential Phases 2–5 added; the Phase 1 database and owner allowlist are preserved.

Read [docs/PRD.md](docs/PRD.md) for implemented requirements, accounting rules and decisions requiring review. [VALIDATION.md](VALIDATION.md) records evidence and external limitations. No real Notion financial records, credentials or `.env*` files are committed.

## Development

Node 22.12+ and npm are required. Docker is required for database tests.

```sh
npm ci
# Create .env.local privately with these two PUBLIC settings:
# VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
# VITE_SUPABASE_ANON_KEY=your publishable key or legacy anon key
npm run dev
```

Never put passwords, secret/service-role keys, database URLs or access tokens in a VITE variable. All VITE values are public. Financial records persist in Supabase, not a browser-only database. Supabase's SDK persists authentication separately; theme and opaque pending-request markers are local preferences/recovery metadata.

## Existing Supabase project: incremental upgrade

Back up the existing database first. In the existing project's SQL Editor as postgres, apply **only the unapplied new files**, in this order. Wrap each complete migration in `BEGIN;` and `COMMIT;` when applying manually:

1. `supabase/migrations/202611160002_planner.sql`
2. `supabase/migrations/202611160003_obligations.sql`
3. `supabase/migrations/202611160004_reports.sql`
4. `supabase/migrations/202611160005_completion.sql`

Do **not** rerun `202611160001_foundation.sql` on the already-provisioned project. Do not reset/drop tables, recreate the Auth user, disable RLS or change the authorized owner. These migrations add tables/functions and extend allowed ledger account/journal types without deleting financial rows. Manual SQL application and CLI migration history must be reconciled before later `supabase db push`; do not blindly mix methods.

Run `supabase/checks/after-migration.sql` and `supabase/checks/application-readiness.sql`: every readiness row must pass. If needed refresh API metadata with `NOTIFY pgrst, 'reload schema';`. New screens require the new schema; a missing migration is shown as an error, not fake balances. No hosted migration has been applied by this implementation session.

For a brand-new project, apply the foundation first and provision exactly one confirmed owner with public signup disabled. [TRIAL.md](TRIAL.md) retains the Phase 1 provisioning procedure; its synthetic five-journal trial is only for a dedicated trial database.

## Workflows

- **Home:** actual cash, liabilities, net worth, safe-to-spend components and recent history. Availability excludes unconfirmed expected income.
- **Planner:** create monthly requirements, purchases or expected income. Select Direct, Tracked or Funded mode; fund/release envelopes without an expense, then post partial spending/receipts. View all overdue items, priorities, close items and explicitly roll the previous month forward.
- **Transactions:** ordinary income/expense/transfer. To purchase with a card, record Expense from the card. Card repayment is a cash-to-card transfer, not another expense.
- **Accounts:** cash/bank/card balances plus debt, receivable, installment and association schedules. Open a contract to partially settle due items. Use Existing Balance only for principal that already existed, avoiding a fabricated new cash advance or purchase expense.
- **Reports:** selected-month expected/actual results, daily recognized activity, all monthly journals with pagination and six-month projected cash flow. Current balances and forecasts are distinguished from historical recognized results.
- **Settings:** themes, reviewed Notion import batches, JSON backups, CSV exports and append-only backup restore.

All confirmed writes require a connection. If a save is uncertain, retry the unchanged form or use **فحص العملية السابقة**. The recovery marker survives reopening; the server confirms a committed result or cancels an uncommitted key so a late request cannot post afterward. Resolve pending operations before new writes or clearing browser data. No financial request payload is stored locally by recovery.

## Notion Monthly Supplies

The connected Notion saved view was read without modifying any source page. Fourteen active-view candidates were extracted to the private workspace file `/workspace/work/my-money-notion-review.json`, **outside this repository**. They are not approved import mappings and have not been applied to hosted Supabase. The Total Value formula/currency interpretation needs review; Sale Price is only a candidate.

In Settings → Notion import, choose that review JSON (retrieve it privately from the workspace). Select and correct each intended row, confirm final EGP values and classifications, save the reviewed batch, inspect its persisted details, then Apply. Source+month identity prevents duplicate imports. Imports create planned requirements only, never historical transactions or automatic card/debt balances. Review Visa/paid/history entries manually to avoid double counting.

Review JSON shape (synthetic example):

```json
{
  "format": "my-money-notion-review-v1",
  "source_url": "https://www.notion.so/SOURCE_PAGE",
  "rows": [
    {
      "source_id": "unique-source-row-url",
      "title": "Example requirement",
      "amount": "100.00",
      "month": "2026-11",
      "due_date": "2026-11-20",
      "kind": "requirement",
      "mode": "direct",
      "priority": 2,
      "recurring": false,
      "selected": false,
      "source_status": "Cash",
      "warning": "Confirm EGP and final amount"
    }
  ]
}
```

## Export and backup

Full JSON export is a consistent owner-scoped server snapshot. A versioned envelope stores the exact JSON text and SHA-256 checksum. CSV contains transaction history only and neutralizes spreadsheet formulas. Neither includes Auth passwords, sessions or allowlist administration. Exported files still contain private financial data: keep them outside GitHub.

Restore checks checksum, schema version 5 and the same Auth UUID, then appends missing immutable IDs atomically. Different existing records cause a conflict; the app never deletes or overwrites live financial data to resolve one. The server validates journal balance, domain links, schedules and envelopes. Files over 20 MB are rejected by the backend. This is not an ownership migration or a replacement for managed PostgreSQL backups.

## Architecture

```text
src/app/                         auth and five-tab composition
src/components/layout/          bottom navigation
src/components/ui/              states and durable recovery banner
src/features/accounts/          balance presentation
src/features/monthly-planner/   monthly requirements and envelopes
src/features/debts/             shared debt/installment/association/card UI
src/features/reports/           dashboard metrics and report details
src/features/settings/          reviewed imports, export and restore
src/features/transactions/      posting and journal history
src/hooks/                      scoped server reads and RPC commands
src/lib/financial/              exact amounts, Cairo dates, backup integrity, recovery
supabase/migrations/            001 foundation, 002 planner, 003 obligations,
                                004 reports, 005 imports/backup/recovery
supabase/tests/                 real PostgreSQL financial and security tests
supabase/checks/                read-only operational checks
```

Dedicated income/installment/reporting concepts share the common journal and schedule models; empty reserved folders do not introduce parallel accounting implementations. API clients have no direct table-write permission. Every new user-owned table has owner RLS and the existing allowlist requirement. Internal journal/validation helpers are not executable by clients. No financial payload is written to application logs.

## Verification

```sh
npm test
npm run typecheck
npm run test:integration  # original provisioning/concurrency/security tests
npm run test:phases       # additive upgrade + all phase financial/security/restore tests
npx playwright install chromium
npm run test:e2e
npm run build
```

Database tests use disposable PostgreSQL 17 and a test-only Supabase Auth role/UID shim. They are never for production: one rollback-only restore fixture resets its disposable tables to test a fresh restore. Real migrations and PostgreSQL/RLS execute in these tests; hosted GoTrue/PostgREST do not.

Browser tests use an iPhone-sized Chromium viewport and intercepted HTTP fixtures for finance flows; the production PWA shell/cache test uses the actual compiled app. Physical iOS, hosted Auth/PostgREST, applying migrations to your cloud database and applying the real reviewed Notion batch remain external acceptance steps. Hosting, domains and installation were intentionally not worked on during Phases 2–5.
