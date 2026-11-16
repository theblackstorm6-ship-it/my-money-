# My Money — Phase 1

Private, single-user Arabic RTL finance PWA. React/TypeScript/Vite, Tailwind, Supabase Auth/PostgreSQL, EGP integer minor units, Africa/Cairo dates. No production seed data, browser financial database, Notion import, debts, associations, installments or advanced reports.

## Real end-to-end trial

For the selected **new Supabase project + Netlify** trial, follow [TRIAL.md](TRIAL.md) in order. It includes transactional migration installation, read-only before/after checks, confirmed-owner provisioning, exact environment variables, HTTPS validation, a persisted income/expense/transfer exercise, and iPhone Home Screen instructions. Hosted Supabase and physical iPhone verification are still pending. Keep synthetic trial records in a dedicated backend.

Netlify now uses `npm run build:trial`, which fails without complete public backend settings and rejects secret/service-role keys. The ordinary `npm run build` allows a fully unconfigured shell for development/tests; a configured build must still pass the safety checks. Public-resource validation after deployment: `npm run check:deployment -- https://YOUR-SITE.netlify.app/`.

## Local setup

Requires Node 22.12+ (Node 24 also supported), npm, and a Supabase project. Docker is needed for the isolated database tests; psql for testing a local Supabase database.

```sh
npm ci
# Create .env.local locally with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
# All .env* files are intentionally excluded from the repository.
npm run dev
```

Only the project's publishable key or legacy anon key belongs in `VITE_SUPABASE_ANON_KEY`. **Never put a service-role key, database password, access token or secret key in a VITE variable**: all VITE variables are public in the bundle. `DATABASE_URL` is a local/server-only test connection and is never read by the app. Do not commit `.env.local`.

### Supabase provisioning

1. Create a Supabase project. Follow the preflight and transactional SQL Editor installation in `TRIAL.md`, or initialize/link a fresh CLI-managed project and run `supabase db push` after inspecting its dry run. Do not mix manual installation and CLI migrations without reconciling migration history. Back up any existing database first; the migration expects a new schema.
2. In Authentication settings disable **Allow new users to sign up**. Create the owner's email/password user through the Supabase admin dashboard, with email confirmed using your provisioning process. No frontend signup is provided.
3. Authorize that specific Auth UUID using an administrative SQL session:

```sql
insert into public.authorized_users(user_id) values ('OWNER_AUTH_USER_UUID');
```

Keep exactly one authorized user in production. Never provide a frontend way to manage this table. Even if signup is accidentally enabled, unapproved users cannot read or write financial records. No RLS policy lets users authorize themselves.

4. Configure Supabase Site URL and allowed redirect URLs for the real HTTPS origin. Set a strong unique owner password and configure Auth rate limits. Sign in through the app. Password recovery/user administration is handled through Supabase in this phase.
5. Create a Cash or Bank account, enter its opening balance (zero accepted), then record income, expenses and transfers. All mutations require a network connection. Card openings express the **positive amount owed**. Card expenses increase liability; cash-to-card transfers repay it.

## Architecture and files

```text
src/
  app/App.tsx                       auth, routing state and shell composition
  components/ui/State.tsx           empty and error states
  components/layout/BottomNav.tsx    safe-area five-tab navigation
  features/
    transactions/                    posting form and transaction history
    accounts/AccountList.tsx         server balance presentation
    dashboard/ monthly-planner/ income/
    debts/ installments/ reports/ settings/  reserved module boundaries
  hooks/useFinance.ts               scoped, race-protected server reads
  lib/
    supabase/client.ts              public-key client
    financial/money.ts              exact parsing and bigint display
    validation/                    reserved for additional validation
  types/index.ts
  styles/index.css
public/
  icons/                           192, 512, maskable, 180px iOS PNGs
  manifest.webmanifest
  sw.js                            source shell-cache template
  _headers                         HTTPS/security/cache headers
scripts/
  finalize-pwa.mjs                  fingerprinted build-time precache
  test-database.sh                 disposable PostgreSQL integrity suite
supabase/
  migrations/202611160001_foundation.sql
  tests/ledger.sql
  functions/                       no Edge Function needed: atomic DB RPC
 tests/unit/ tests/integration/ tests/e2e/
```

Feature folders reserved for future work contain no stub financial behavior. App composes the shell, account, history and posting components. Tab navigation is intentionally lightweight, without a routing dependency. Tabs reset on reload.

## Schema and financial contract

- `authorized_users`: administrative allowlist, RLS enabled with no user-access policy.
- `accounts`: user-owned Cash, Bank and credit-card accounts plus internal income, expense and opening-equity accounts. Currency is constrained to EGP.
- `transactions`: immutable through the client API, typed journal metadata, server timestamp, request payload for idempotency comparison, per-user unique request UUID.
- `ledger_entries`: double-entry signed debit/credit amounts, owner-composite foreign keys prevent cross-owner posting. Deferred constraint triggers reject incomplete or unbalanced journals at transaction commit.
- `account_balances`: security-invoker view that sums entries under RLS. Returns exact minor-unit totals as text, decoded as bigint in the browser. Client sums of server-provided cash balances are a display aggregate only; the ledger remains authoritative.

Positive entries are debits; negative entries are credits. Assets normally have positive balances; card liabilities have negative ledger balances, shown as positive amounts owed in the Accounts screen.

| Operation                 | Debit       | Credit |
| ------------------------- | ----------- | ------ |
| Asset opening             | Asset       | Equity |
| Card opening              | Equity      | Card   |
| Income                    | Destination | Income |
| Expense                   | Expense     | Source |
| Transfer / card repayment | Destination | Source |

`post_transaction(p_key, p_kind, p_amount, p_source, p_destination, p_description, p_account_name, p_account_kind)` is the only financial write API. It returns the journal UUID. It validates ownership, account types, integer amount, distinct transfer endpoints, description limits and request shape. Creating an account and its opening journal is one call. Zero openings use two zero-valued entries. Other transactions must be positive. Amount limit per posting is 1,000,000,000,000 minor units. Negative asset openings and overdraft prevention are outside Phase 1; expenses may take an asset below zero.

A transaction-scoped per-user advisory lock serializes mutations, including concurrent duplicate requests and creation of internal ledger accounts. The same UUID and identical parameters return the original journal; altered parameters with the same UUID fail. Any SQL exception rolls back the whole operation. Client roles have SELECT only, gated by RLS; no direct insert/update/delete privilege. Security-definer functions use an empty search path and fixed schema references. No frontend balance writes, service-role access or financial console logging exist.

The form retains its request UUID during retries while open. **After an ambiguous network failure, retry the unchanged form before closing it.** Closing/reloading loses that in-memory key; review history before submitting a new request. There is no offline queue. This is a known recovery limitation, not an exactly-once guarantee across browser restarts.

## Tests

```sh
npm test                       # Vitest exact money parsing/formatting
npm run typecheck
npm run test:integration        # Docker PostgreSQL 17, disposable database, cleaned up
npx playwright install chromium # use --with-deps on a supported admin-enabled CI host
npm run test:e2e
npm run build
```

`npm run test:integration` executes the real migration and SQL suite using a minimal test-only `auth.users` / `auth.uid()` and role shim. It checks openings, zero balances, income, expenses, transfers, reconciliation, card liabilities, idempotency, concurrent retries, partial-journal rejection, injected mid-write rollback, RLS isolation, unapproved signup, anonymous denial and direct-write denial. It never uses production data. To run against a **disposable local Supabase** database with the real Auth schema, apply the migration then run `DATABASE_URL=... npm run test:db`. Do not run test fixtures against production.

Playwright runs an iPhone-sized Chromium viewport: missing configuration state and the complete sign-in/account/income/expense/transfer/history/theme/navigation workflow. The workflow uses **isolated intercepted HTTP fixtures**, not live Supabase. It tests the UI contract; SQL tests verify actual persistence/integrity. A third browser test uses the production build to verify shell precaching, offline reopening and exclusion of authenticated API responses from caches. Hosted Supabase Auth/PostgREST integration and physical iOS Safari installation remain deployment acceptance checks. See `VALIDATION.md` for results and limits. CI runs unit, database, browser, type and build checks.

## PWA and HTTPS deployment

`npm run build:trial` produces the configured `dist/`. Deploy that directory on Netlify using the included `netlify.toml`, or another static HTTPS host with equivalent headers and SPA fallback. Set the two public VITE variables in the host build environment. Netlify issues HTTPS certificates; enforce HTTPS in site settings. The app is not deployed by this repository. CSP permits Supabase's standard hosted domain only; adjust `connect-src` for a self-hosted/custom-domain backend. Do not relax the entire policy. Include `public/_headers` equivalents if your host does not honor that format.

The build creates a unique service-worker cache version from the shell and worker contents, and precaches the compiled JS/CSS, HTML, manifest and icons. Only same-origin, allowlisted public shell resources and fingerprinted assets are cached. Requests containing Authorization, cross-origin Supabase calls, RPCs, API paths and query-string requests are never cached. No financial response or token is stored in Cache Storage. Supabase's Auth SDK persists its session separately in browser storage; theme preference is stored locally.

The new worker waits for all old clients to close. There is no forced `skipWaiting`, reload or schema-data migration in a worker. Save/retry pending operations, close all app tabs/windows, then reopen to activate a new release. Keep old fingerprinted assets available during deployments where possible. Mutations remain server-authoritative. The PWA opens its shell offline after installation, but financial actions require a connection.

On a real iPhone: open the HTTPS URL in Safari, Share → Add to Home Screen. Confirm correct name/icon, standalone mode, RTL, dark theme, top/bottom safe areas and keyboard behavior. Test sign-in, each posting flow, offline rejection, closing/reopening, an update while a form is open, and API absence in Cache Storage. **Physical iPhone installation has not been verified.** A browser viewport is not device verification.

## Known limits and Phase 2 proposal

Phase 1 supports account creation/openings, generic income/expense classification, transfers, card ledger semantics and the newest 100 history entries. Planner and Reports tabs clearly identify deferred functionality. No editing/deleting journals, reversals, archive, categories, search/pagination, backdating, reconciliation import, recurring obligations, budgets, debt/association/installment workflows, push notifications or advanced reporting are implemented. Account and transaction forms use one currency. No full PRD document was available beyond the supplied scope.

Before release, provision hosted Supabase, validate real Auth/PostgREST plus deployment headers, exercise backups/restore, and test a real iPhone. No real credentials were supplied or production deployment performed.

Proposed Phase 2: (1) durable ambiguous-request recovery and audited reversal entries; (2) transaction pagination, filters, account archive and reconciliation tools; (3) categories, monthly budgets and planner with recurring obligations; (4) basic cash-flow and spending reports. Define and test ledger semantics before later debt, installment and association modules. Begin Notion import only after separate authorization and a mapping/deduplication plan.
