# Phase 1 validation — 16 November 2026

Executed in a Linux workspace. No real owner credentials or hosted Supabase project were available.

| Check                       | Result               | Evidence / scope                                                                                                                |
| --------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Vitest                      | 26 passed            | Money parsing/formatting plus trial environment completeness, HTTPS/CSP compatibility and rejection of secret/service-role keys |
| PostgreSQL integration      | 22 assertions passed | PostgreSQL 17 Docker; real migration with test-only auth role/uid shim                                                          |
| Playwright                  | 3 passed             | iPhone 13 viewport in Chromium; unconfigured shell, isolated HTTP-contract financial workflow, production PWA                   |
| TypeScript                  | Passed               | Strict `tsc --noEmit`                                                                                                           |
| Production build            | Passed               | TypeScript + Vite + generated versioned service worker                                                                          |
| Production dependency audit | 0 vulnerabilities    | `npm audit --omit=dev --audit-level=high` at implementation time                                                                |

Database assertions cover opening balances, zero-opening account creation, income, expense, transfers and cash conservation, reconciliation, liabilities/card repayment, exact retries, mismatched retries, concurrent retries, journal balance, rejection of incomplete journals, rollback after an injected entry failure, no direct client writes, anonymous denial, unapproved-signup denial, and separation of approved users including cross-owner posting rejection.

Browser workflow fixtures exist only under tests. They verify sign-in form integration, creation of Cash and Bank accounts, income, expense, transfer, retry after failed save, displayed account balances and history, dark mode, all tabs and sign-out. They do not verify real Supabase Authentication or PostgREST. Database tests independently exercise PostgreSQL with authenticated and anonymous roles.

Production PWA verification starts the compiled app, waits for an active worker, checks precached JS/CSS, verifies an authenticated API response is absent from Cache Storage, switches the browser offline and reloads the shell successfully. No financial API cache is introduced.

Not verified: physical iPhone installation, Safari/WebKit behavior, hosted Supabase Auth/PostgREST, deployment HTTPS/headers, real-world backup recovery, accessibility with assistive technology, or production load. No production deployment or real financial data was used. The initial browser dependency installer could not elevate to install OS packages; downloading Chromium alone succeeded and all Chromium tests ran successfully with the existing OS libraries.

Release steps, environment variables, exact schema semantics, known limitations and Phase 2 proposal are documented in README.md. In particular, retry idempotency currently survives retries in the open form, not closing/reloading after an ambiguous response. Review history before creating a new request after such an interruption.

## Real-trial preparation update

Reviewed README and this validation record before preparing the new Supabase + Netlify trial. See `TRIAL.md` for the complete operator checklist. No Phase 2 features were started.

Added and exercised on disposable PostgreSQL 17: the 7-field pre-migration check, 15-row post-migration security/readiness check, 4-field read-only reconciliation check, and confirmed-owner provisioning helper (same-owner reruns succeed; a different second owner is rejected). The existing 22 financial/security assertions still pass. The test-only Auth shim was extended within the test run to exercise confirmed-user provisioning; this is not a real hosted Auth service.

The strict `build:trial` correctly refuses a missing backend configuration; unit tests also verify rejection of secret/service-role keys without echoing them. Netlify uses this strict build, Node 22 and the existing HTTPS headers. HTML at `/` now explicitly revalidates. Inputs use 16px text for iOS focus behavior; this is a code change, not physical-device evidence. Initial financial loading now remains visible until a scoped server snapshot exists, avoiding a transient zero balance before the first read completes. Invalid development endpoint settings show setup state instead of crashing the app.

Unit tests, strict type checking, the 3 existing browser tests, and the ordinary production build were rerun after preparation. Browser tests still use mocked financial HTTP endpoints except the real production shell-cache test. No configured-backend `build:trial`, public HTTPS deployment checker, hosted migration, hosted login/posting, real Supabase Auth/PostgREST integration or iPhone installation has been verified, because a new project/site has not yet been provisioned or connected here.

`npm run check:deployment -- https://YOUR-SITE.netlify.app/` is provided for the public hosting checks once deployed. Do not interpret its success as financial workflow or iPhone verification. Provision the new project and owner, run every SQL check, complete the persisted balance exercise, then perform the physical iPhone checklist before accepting the trial.
