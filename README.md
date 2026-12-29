## Release 3.11.1 — unpaid-first lists

[Behavior and preserved histories](docs/UNPAID-FIRST.md). Unpaid/partial occurrences appear by nearest due date; paid occurrences are in a collapsed Completed Payments section with a count. Reversals return them to the active list. Each installment and recurring month remains independent. No new database migration or financial calculation change.

## Release 3.11.0 — simple Home and safe repayment corrections

[Financial definitions, investigation limits and manual migration 015](docs/HOME-AND-REPAYMENT-CORRECTIONS.md). Home has Cash, Debit/Visa, monthly Credit dues and Remaining. Credit is included within funding totals, not added again. Cards exposes recorded repayments with explicit, audited cancellation. No production financial record has been changed by this release. Apply the read-only function migration 015 manually to populate the new Cash/Debit partition; the UI remains compatible with 014 while awaiting it.

## Release 3.10.1 — simpler planner UI

[Screen-by-screen changes, preserved advanced tools and validation](docs/UX-SIMPLICITY.md). This UI update needs no new Supabase migration and preserves all existing financial records and formulas. The owner reported migration 014 and all eleven readiness checks successful; this was not an independent authenticated database verification.

## Release 3.10 — per-purchase repayments

[Safe manual migration 014, allocation rules, reconciliation and testing](docs/PURCHASE-REPAYMENTS.md). No hosted migration or production financial-data verification is claimed. The new UI activates after database readiness; existing functionality remains available before migration.

# My Money — Salary Forecast & Credit Card Planner

The existing private Arabic RTL PWA, redesigned around **“How much of next month's salary will remain?”** React/TypeScript/Vite, Supabase Auth/PostgreSQL/RLS, EGP integer minor units and Africa/Cairo dates remain unchanged. The existing owner, database, environment settings, deployment and PWA infrastructure are retained.

**Current release — 3.9.0:** [Recurring obligation editing: month / forward / entire series, preview and protected history](docs/RECURRING-EDIT-SCOPES.md). Default scope is Forward. Apply the complete additive **migration 013** after 012 to enable the editor; publishing the frontend does not apply SQL. No data reset is part of this release. Production remains https://my-money-8xn.pages.dev on the existing Cloudflare branch `feature/salary-first-credit-forecast`.

**Preserve all financial data:** do not run earlier reset/cleanup scripts for this upgrade. Authentication, ownership, environment variables, connections and integrations are unchanged.

**Notes and iPhone interaction:** [migration 010 / universal notes](docs/UNIVERSAL-NOTES.md) and [standalone PWA behavior](docs/IPHONE-PWA-EXPERIENCE.md) remain supported, including Arabic/English, themes and accessible text sizes. Existing migration 009 introduced [Cash/Debit/Credit allocation](docs/BILINGUAL-ALLOCATION.md).

**Universal financial actions:** [migration 008 and local test steps](docs/UNIVERSAL-LIFECYCLE.md) add month-only/forward edits, single-occurrence cancellation, future stopping, safe corrections and ordinary recurring association contributions. Run the complete guarded 008 package after 007.

**Earlier user-testing fixes:** see [migration 007 and the verification checklist](docs/USER-TESTING-FIXES.md). Income management is now a dedicated page, credit cards are optional, and records have safe edit/cancel/delete actions. Do not rerun migration 006.

**Windows laptop trial:** follow [the local setup guide](docs/WINDOWS-LOCAL.md) for the correct branch, exact migration procedure, PowerShell commands and manual test order. The app is already deployed and installed on the owner’s iPhone; this guide is for local development and testing.

## Run the updated application

Use branch `feature/salary-first-credit-forecast` (PR #1). Node 22.12+ is required.

```sh
npm ci
npm run dev
```

Keep your existing private `.env.local`:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_PUBLISHABLE_OR_LEGACY_ANON_KEY
```

These are public browser settings. Never put passwords, database URLs, access tokens or service-role/secret keys in VITE variables or Git. Financial records sync to Supabase. Only theme, SDK authentication and opaque request-recovery metadata are stored locally.

## Existing database: migrations in order

Migrations 001–005 are prerequisites; the owner reported they were already applied. **Do not rerun them or reset the database.**

1. Take and verify a private PostgreSQL backup, including the `public` and `auth` schemas. Do not commit the backup.
2. If 006 is not already installed, follow [the Windows setup guide](docs/WINDOWS-LOCAL.md) and use the complete guarded `supabase/checks/006-complete-guarded.sql`. Never apply a selected fragment.
3. Run `supabase/checks/salary-readiness.sql` and `supabase/checks/application-readiness.sql`. Every `passed` value must be true (16 and 14 rows respectively).
4. Apply 007, then [008](docs/UNIVERSAL-LIFECYCLE.md), then [009](docs/BILINGUAL-ALLOCATION.md) once if missing, using their complete guarded files.
5. Run this branch locally with the same public environment settings; sign in with the existing owner.

006 is additive: it preserves accounts, journals, old planning/schedules, Auth and allowlist membership. It adds synced planner/card tables and security-checked RPCs, mirrors existing plans by identity, and adds compensating reversals. It does not import Notion records or automatically attribute old card debt to particular purchases. Existing cards need manual billing configuration and review of their current available credit. Existing installments can be explicitly assigned to opening card debt; their original dates and prior payments remain intact.

Do not merge/release the redesigned client before applying 006. The old `main` client remains compatible with the upgraded database. If using the Supabase CLI later, reconcile manually applied migration history before `db push`. No hosted database migration was executed by this development session. For a genuinely new database, follow the original owner-provisioning instructions in [TRIAL.md](TRIAL.md), then apply migrations in order; do not reprovision an existing owner.

## Quick trial

- Home opens **next month** automatically. Configure base salary and a cash/bank account, then add recurring obligations. Navigate forward to see automatic projections; there is no New Month action.
- Budget → edit an item for this month only or from this month forward. Confirm actual income or partial payments; the Paid view can reverse mistakes without deleting the original journals.
- Cards → enter each card's bank, limit, available credit, closing day, due day and month offset. Opening debt is counted once on its nominated due date; allocate existing installments from that amount rather than recording a new purchase.
- Add purchases, installments, advances, repayments or refunds through the central **+**. An existing recorded purchase can be linked to a planned item instead of posting it again. Correct remaining future installments while paid and prior amounts remain fixed.
- Wishlist → experiment with cash, Visa or installments, inspect the affected months, then explicitly approve the chosen scenario. Approval creates a plan, not a real purchase.
- Settings → JSON backup, restore preview/acknowledgement, CSV export, old accounts/journals/contracts/reports and the existing reviewed import interface. **No real Notion records have been imported.**

Expected income and confirmed actual income stay distinct. Monthly remaining salary includes paid **and** unpaid commitments, so paying a bill does not create extra salary. Outstanding amounts and overdue original months are shown separately. Actual cash overspending changes the forecast while preserving the original estimate. A configurable global buffer reduces safe-to-spend; prior-month surpluses are not carried forward.

All confirmed writes are online, backend-atomic, owner-authorized and idempotent. If a save is uncertain, retry unchanged or use **فحص العملية السابقة** before starting another mutation. No financial payload is written to logs or stored in recovery markers.

## Backup and compatibility

JSON export is a consistent owner-scoped schema **7** snapshot with exact payload text and SHA-256 checksum. Restore accepts versions **5, 6 and 7**, requires the same Auth UUID, shows a preview, and atomically appends missing IDs. It never resolves a conflict by overwriting/deleting existing financial records. A stale backup that disagrees with a live edited row is rejected. Version 5 legacy plans are mapped to the new planner on restore. Maximum backend payload: 20 MB.

Application exports do not contain Auth credentials or administrative owner provisioning; keep a PostgreSQL backup for full disaster recovery. CSV contains journal history only and neutralizes spreadsheet formulas. Keep all exports private and outside Git.

The earlier PR's `my-money:salary-forecast:v1` browser data is left untouched. If present, Settings offers a private review download; it is never silently trusted as synced financial state. Re-enter reviewed items using Smart Add. Existing Notion review/import remains explicit and duplicate-protected; no automatic migration of local drafts or real Notion financial records occurs.

## Architecture and verification

```text
src/features/salary-planner/    workspace, monthly budget, cards, wishlist, Smart Add
src/features/monthly-planner/  reused SalaryForecast component, legacy planner
src/features/settings/         existing reviewed import/export/restore
src/lib/financial/             exact money, Cairo dates, recovery, forecast helpers
supabase/migrations/           existing 001–005 + additive 006 salary planner
supabase/checks/               read-only production readiness checks
supabase/tests/                disposable financial/security/restore regressions
```

```sh
npm test
npm run typecheck
npm run test:integration   # original ledger/provisioning/concurrency regressions
npm run test:salary        # migrations 001–006, all earlier phase tests, new SQL tests
npx playwright install chromium
npm run test:e2e           # mobile UI contracts + production offline shell
npm run test:salary:live   # actual PostgreSQL + PostgREST + browser workflow
npm run build
```

Database/live tests require Docker and use isolated disposable containers with synthetic data. **Never run `supabase/tests/*` fixture scripts on the hosted project.** Restore fixtures reset only their disposable tables inside a rolled-back transaction. The live browser test intercepts only login to issue a test identity; actual financial HTTP requests run against real local PostgREST/PostgreSQL/RLS.

See [docs/PRD.md](docs/PRD.md) for calculation rules and review decisions, and [VALIDATION.md](VALIDATION.md) for evidence. Physical iPhone/Safari installation, hosted Auth/PostgREST with 006 and a real bank's statement reconciliation still require manual acceptance. No hosted or physical-device success is claimed.
