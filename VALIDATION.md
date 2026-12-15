# Release 3.11.1 — unpaid-first presentation

67 unit tests cover stable due ordering, large integer outstanding amounts, partial/completed/inactive partitioning, immutable inputs, independent installments/months and Home overdue/completed selection. Browser contracts cover bilingual collapsed/count labels and narrow Extra Large layout across Home/Budget/Cards. Real local PostgreSQL/PostgREST browser scenarios verify immediate completion/reversal transitions, independent future installments/recurring months, history/notes and reload persistence. TypeScript and the production build are required. No backend code, migration, financial allocation or historical-date changes are included. Production financial records and physical iPhone behavior are not independently verified by these tests.

---

# Release 3.11.0 — funding breakdown and recorded repayment corrections

[Definitions, manual SQL and production investigation limits](docs/HOME-AND-REPAYMENT-CORRECTIONS.md).

Local validation: TypeScript and production build; 61 unit tests; 26 browser/PWA contracts, including AR/EN 320px Extra Large, four compact Home metrics, empty state and safe pre-015 fallback; four PostgreSQL/PostgREST browser scenarios, extended with recorded-repayment metadata editing, explicit cancellation, reopened purchase allocations, unchanged salary availability, original timestamps and reload persistence. PostgreSQL repayment suite passes 55 assertions (39 existing + 16 new), 11 existing repayment readiness checks and six new home-summary readiness checks; five new preflight checks also pass before 015.

New native SQL cases verify the exact funding partition; Debit repayment counted once; one real payment row; genuine event timestamps/card identity; confirmation required; retry/repeated cancellation protection; original timestamps and allocation audit rows preserved; debt/dues reopened; cross-month Cash allocations; explicit unallocated payment behavior; refunds; and closed statement originals/approved forecasts. The read-only wrapper does not change forecast data. Only disposable local databases were used. Hosted migration 015, the identity/reality of the owner's approximately EGP 155 and physical iPhone acceptance are not claimed verified.

---

# Release 3.10.1 — extreme simplicity and progressive disclosure

[Full screen audit, preserved tools and limits of the credit-number investigation](docs/UX-SIMPLICITY.md).

Local TypeScript and production build pass. **61 unit tests**, **25 browser/PWA contract tests**, and **4 real local PostgreSQL/PostgREST browser scenarios** pass. New contracts verify four Home decisions, primary date/Save fields, optional templates/icons/recurrence/notes, three distinct Credit metrics, one primary repayment amount, advanced tools, AR/EN, Light/Dark, reload and 320px Extra Large layouts. Existing workflows explicitly open the optional UI controls before using them. Native browser scenarios continue to verify obligation creation/edit/payment, recurring scopes, notes, credit purchase/refund/correction, partial/full/bulk and installment repayments, stored-payment matching, lost-response retry, exact balances and reload persistence.

The existing native PostgreSQL repayment suite (**39 assertions**, **11 readiness checks**) and credit/planner regression suite also pass. There are **no SQL migration or backend changes** in this release, and no hosted financial records were accessed, deleted or modified. The owner reported all hosted 014 readiness checks true before this work; that is user-reported evidence, not an independent financial-data inspection. The production EGP 154 difference remains unverified without its actual dated owner snapshot; formulas and labels are traced in the audit document and a read-only diagnostic is linked there. Browser screenshots use synthetic data only. Physical iPhone/Safari acceptance remains manual.

---

# Migration 014 source-format recovery

The owner-supplied production catalog diagnostic was verified against its SHA-256. Its 13,622-byte forecast body differs from the approved 13,532-byte body only by 90 CR bytes in Windows CRLF pairs. Removing only those paired CR bytes yields the original approved source exactly; no financial logic differs. The original preflight, migration input guard and readiness hash predicates remain unchanged.

[Guarded repair, exact hashes and manual instructions](docs/MIGRATION-014-LINE-ENDINGS.md). Native PostgreSQL 17 reproduces seven TRUE/one FALSE, validates the formatting-only repair without any financial/Auth/forecast/metadata change, rejects unreviewed source, confirms repeat no-op and eight TRUE, then executes a real CRLF-encoded 014 migration and obtains all eleven readiness checks plus all 39 repayment assertions. Normal LF migration tests, TypeScript and production build pass. Hosted repair and 014 application remain manual and are not claimed completed.

---

# Release 3.10.0 — per-purchase credit repayments

[Root causes, definitions, safe manual migration 014 and limitations](docs/PURCHASE-REPAYMENTS.md).

Local validation passes: TypeScript, production build, **58 unit tests**, **21 browser/PWA contract tests**, and **4 real local PostgreSQL/PostgREST browser scenarios**. New repayment coverage verifies partial/bulk/single-installment defaults, Debit, notes, one-posting retry after a lost response, explicit unallocated repayments, later internal allocation without another journal, reload persistence, collapsed history with filters/sorting, Arabic/English and narrow Extra Large layouts.

The new **native PostgreSQL 17** allocation suite passes **39 assertions**, plus **11 read-only readiness checks**. It tests unchanged Auth/legacy financial rows on upgrade, genuine legacy timestamps and stable ID ties, creation-time immutability, correction audits, original-date preservation, cross-row deferred constraints, card/due caps, full/partial/multiple/bulk repayments, fees/refunds/closed statements, idempotency, failure rollback, owner isolation, backup/restore and the exact synthetic EGP 154 reconciliation. Foundation/concurrent idempotency, historical phase/salary/lifecycle, notes, credit, recurring and disposable full-reset regressions also pass. The December-cleanup fixture was corrected to explicitly date its synthetic November openings, independent of the machine's current month; production cleanup code is unchanged.

**Hosted migration 014 and production financial balances are not verified or changed by this work.** Per-item repayment UI is capability-gated until manual application. Physical iPhone/Safari acceptance remains manual; automated mobile tests use Chromium. Public deployment verification is separate from authenticated database verification. No new dependency or Supabase configuration change is required. The build has a non-blocking bundle-size advisory; no lint command is configured.

---

# Release 3.9.0 — recurring edit scopes

[Root cause, precise eligibility/override rules and migration 013](docs/RECURRING-EDIT-SCOPES.md).

Local TypeScript, production build, 55 unit tests and 21 browser/PWA contract tests pass. New browser contracts verify three visible scopes, Forward default, preview-before-write, exact scope/policy payloads, invalidation after editing, Arabic/English, narrow screens and explicit migration gating. Embedded PostgreSQL/PGlite in a temporary directory validates migration/application, every old financial row and Auth preservation, all recurring SQL cases and existing notes/credit regressions. No new project dependency is added.

The GitHub Actions workflow also runs the new `test:recurring` suite on native PostgreSQL 17 and a separate PostgreSQL/PostgREST browser scenario exercising all three scopes, older records, future generation, paid/history/override/notes protection and reload persistence. Existing posting, credit, notes, lifecycle and backup suites remain required. Consult the latest commit's green checks for final native SQL/browser evidence. No dedicated lint command is configured.

**Hosted migration 013: pending manual execution, not claimed applied. No user data reset or deletion is part of this task.** The new editor is capability-gated until 013. Physical iPhone/Safari remains a manual acceptance check; browser tests use Chromium emulation.

---

# Release 3.8.0 — coordinated polish and owner reset

[Scope, design decisions and exact manual reset steps](docs/FINAL-POLISH-RESET.md).

Local validation: **55 unit tests**, **16 browser/PWA contract tests**, TypeScript and production build pass. New coverage includes 168 unique schema-compatible icon IDs, Arabic/English search, templates without automatic mutations, explicit duplicate acknowledgement and changed-field escape, monthly settlement deduplication, narrow Extra Large RTL layout and post-reset empty UI. Gitleaks reports no secrets; `git diff --check` passes. No lint command is configured.

The existing GitHub Actions workflow runs foundation/phase/notes/credit SQL suites, the exact guarded reset and post-reset checks, real PostgreSQL/PostgREST browser flows, and the final build against the pushed commit. New real-DB coverage verifies recurring icon override persistence, legacy schedule payment without an account selector, refund retry idempotency, and Cash/Debit clearing removal during owner-scoped reset. Consult the latest commit's green checks for final CI evidence. No production reset is performed by CI.

**Production financial reset: PENDING manual execution.** Administrator access is unavailable here. A published SQL file, synthetic reset tests and a successful Cloudflare deployment do not mean the hosted data was deleted. The existing reset script produces `FINANCIAL_RESET_COMMITTED` only after its checks/commit; the read-only follow-up has 25 results (22 owner table counts plus authorization/Auth/RLS). Physical iPhone/Safari testing remains an owner acceptance step.

---

# Release 3.7.0 — salary planner validation (21 November 2026)

Current scope: account-free Cash/Debit confirmations and credit repayment, native date selection/weekday display, contextual descriptions, simplified everyday navigation. [Migration and rollout instructions](docs/SALARY-PLANNER.md).

- 49 Vitest tests passed; type checking and production build passed.
- 13 browser/PWA regression tests passed (Arabic/English, font sizes, 320px layouts, offline shell/private API exclusions).
- 2 browser scenarios against real **local** PostgreSQL/PostgREST passed: salary/Cash/Debit planning and confirmations with reload; credit purchases, protected edits/refunds, installments, payment retry and statement reconciliation.
- 46 PostgreSQL credit/planner assertions passed, including both additive upgrade sentinels, every old financial row/Auth preservation, Cash/Debit correction, actual payment-month deduplication, no-wallet repayment, RLS isolation, rollback and version-12 backup round trip. Both readiness files returned seven true checks each.
- 32 notes database assertions passed. The existing salary/phase regression suite passed 224 assertions; original foundation integration tests also passed.

All database execution used disposable local containers with synthetic identities. No hosted financial data, Auth or configuration was changed. Actual iPhone/Safari picker behavior and the hosted migration remain manual verification steps. New account-free payment forms are gated by `planner_version=12`; existing payment forms remain available before the migration. Legacy ledger/account APIs are retained, not rewritten into new assets.

---

# My Money 3.3.0 — validation evidence

Scope: the user's Salary Forecast & Credit Card Planner redesign, implemented on the existing `feature/salary-first-credit-forecast` branch / PR #1. Existing Supabase/Auth/owner/ledger/PWA/deployment configuration remains. `main` is not merged or deployed by this work.

## Executed checks

| Check | Result | Scope |
| --- | --- | --- |
| Vitest | 38 passed | Exact minor units/Arabic digits, Cairo boundaries, backup integrity/CSV safety, salary/credit helpers, recurring identity and cutoff behavior |
| PostgreSQL upgrade + financial suite | 224 PASS assertions | `npm run test:salary`: real PostgreSQL 17, migrations 001–009, original phases plus new salary/card/restore regressions; synthetic Auth role/UID shim |
| Readiness | 49 passed | 16 salary checks, 14 application checks, 5 version-007 management checks, 8 version-008 lifecycle checks and 6 version-009 allocation checks: RLS/grants, helper isolation, balanced journals and bounded allocations |
| Original integration suite | Passed | Foundation/provisioning, concurrent idempotency, owner repeat safety, second-owner denial and reconciliation |
| Mobile browser contracts / PWA | 8 passed | Next-month landing, navigation/themes/sign-in boundary, relevant Smart Add fields, preserved old browser drafts, production offline shell/API cache exclusion |
| Browser + real local API/database | 1 passed | Compiled app → real PostgREST 13 / PostgreSQL 17 / RLS; only login response uses a synthetic signed test identity |
| TypeScript | Passed | Strict type checking |
| Secret scan | No leaks found | Gitleaks scanned staged source; no `.env*`, private backups or real Notion review records are tracked |
| Production builds | Passed | Normal unconfigured build and configured `build:trial` using explicitly synthetic public settings in browser test servers |

## Financial scenarios

All earlier foundation/planner/debt/installment/association/report/import/restore regressions remain in the SQL suite. Original owner/account/journal sentinel survives every additive upgrade.

New database scenarios cover statement cutoff and short months; exact installment pennies; independent ledger-derived card availability; opening debt counted once; repeated charge requests; partial repayments changing unpaid totals without increasing projected salary; one-month versus forward edits; estimate versus actual income; paid-month snapshots; payment reversal; cash overruns; zero confirmed income; draft/read-only wishlist scenarios and explicit approval; refunds/cancellation; correcting only future installments while preserving prior/paid amounts; advance principal plus configured fee/interest and both-journal reversal.

Additional regressions cover linking an existing card purchase without another expense/schedule, reversing a mistaken link without canceling the original purchase, refunds after full repayment retaining paid history as issuer credit, explicit legacy installment/card mapping and duplicate-settlement denial, canceling that mapping, separate original-month overdue records, current due notifications independent of selected month, and invalid schedule rollback without partial journals/events.

Fresh schema 6 backup restore includes all new metadata, reversed journals, applications and paid snapshots; repeated restore is stable. A separate fresh schema 5 restore preserves the old ledger and maps legacy plans. Distinct same-title old plans remain separate. Existing plan/import API calls still appear in future projections. Unauthorized/anonymous planner writes and unauthorized reads are denied.

Fixtures use transaction-local TRUNCATE **only inside isolated disposable Docker test databases**, followed by restoration/rollback. No production migration or client RPC resets/deletes financial records. **Never run `supabase/tests/*` on the hosted project.**

## Browser evidence

The real local API browser trial creates a cash account, base salary, recurring rent and card; records a purchase and partial obligation payment; confirms different actual salary; reverses a payment; experiments with wishlist installments; approves a purchase; repays/refunds a card; reloads to verify persistence; edits recurrence forward; changes theme; downloads/checks a schema 6 backup; previews and restores it without overwriting. It also simulates a committed command with a lost HTTP response, reloads and resolves the pending key without resubmitting the financial mutation. It asserts forecast values and no uncaught browser errors or horizontal overflow at an iPhone-sized viewport.

Separate fixture-based tests check next-month default, four tabs, month navigation, Settings/sign-out, invalid login, Smart Add field relevance/cancel safety and keeping old browser-only financial drafts intact. The production PWA test verifies precached JS/CSS, offline shell reopening and absence of authenticated financial API responses in Cache Storage.

## External acceptance and limits

- Migration 006 ran against real **local** PostgreSQL and local PostgREST, not the hosted Supabase project. User previously reported applying 001–005 and all 14 readiness checks. Apply only 006 after verifying a private PostgreSQL backup; keep the existing Auth user/owner and public environment settings.
- Real hosted Supabase GoTrue login/refresh/email flows and hosted API configuration have not been verified by this development session. The live browser test supplies a test JWT; it is not hosted Auth testing.
- An iPhone-sized Chromium viewport is not Safari or a physical iPhone. Physical-device interaction and Home Screen installation remain manual acceptance steps. No hosting/domain configuration was changed.
- No real Notion financial records were imported. Any prior private review file remains outside the repository. Old browser-only drafts are exported for review, not automatically posted.
- Bank calendars/holidays, installment allocation decisions, advance fees/interest, initial card debt and old-installment mappings require owner confirmation. No bank connection, automatic interest accrual or push/background reminders are implemented.
- Backup restore deliberately rejects conflicting live records rather than replacing them. Application exports do not back up Auth credentials or owner administration. See [README.md](README.md) and [docs/PRD.md](docs/PRD.md).

## Migration packaging/recovery regression (18 November 2026)

The provided original 651-line SQL file/ZIP was byte-checked against the full migration source. The reported last line matches line 96 of that wrapper. The disposable database suite reproduces a first-96-lines execution that returns no SQL error but loses uncommitted DDL on disconnect. It then verifies partial-schema refusal, applies the full guarded package with Auth/owner fingerprints and readiness checks before COMMIT, receives `MIGRATION_006_COMMITTED`, and rejects a second application. The suite now reports 127 PASS assertions. The actual hosted attempt remains unverified pending the catalog diagnostic; no hosted recovery/reset was executed.

## User-testing fixes — 18 November 2026

The full local suite now reports **36 unit tests, 160 PostgreSQL PASS assertions, 35 readiness checks, seven mobile/PWA browser contracts and one expanded real local API/browser workflow**. Strict type checking, configured/unconfigured production builds and staged-source secret scanning are checked before push. Source 006 and its guarded package remain unchanged. The new guarded 007 package is applied by the database test harness, compared against its source, checks Auth/owner fingerprints before COMMIT and returns `MIGRATION_007_COMMITTED`.

New scenarios reconcile a 28,000 salary alone, a separately stored 4,000 income source, salary month adjustments, legacy collections and expected versus actual receipt values. Tests cover unconfirmed month deletion, forward cancellation preserving earlier months, atomic confirmed-payment correction/failure rollback, wishlist deletion, zero-card startup, persisted hidden-card preference, card archive/restore, outstanding-debt closure rejection, closure after paid plans and issuer-credit settlement, refund/repayment editing, independent cash-journal correction/cancellation, legacy installment contract replacement/cancellation and the cancelled-contract settlement guard. Schema 7 fresh/repeated restore preserves new metadata; the legacy schema 5 restore/API fixture also reruns against the upgraded schema. Cross-user mutations remain denied.

The expanded browser workflow exercises the dedicated income breakdown (28,000 plus an explicit 4,000 source), deleting that source for one month, forward cancellation, actual receipt correction, hiding/restoring navigation with central Add retained, closing a zero-debt card, refusing closure with debt, deleting/editing wishes, correcting/cancelling a legacy installment and an independent cash expense. These use actual local PostgreSQL/PostgREST/RLS and synthetic Auth login.

**The actual hosted source of the user's extra 4,000 EGP is unverified.** A confirmed frontend issue (using the after-confirmation figure under an expected-income label) was corrected. No stored source is presumed duplicate or deleted automatically. `supabase/checks/diagnose-income.sql` is a read-only owner-scoped diagnostic for the affected selected month. Apply 007 manually after completed 006, then use the Windows checklist in `docs/USER-TESTING-FIXES.md`. No hosted mutation or production deployment was performed.

## Universal lifecycle verification (008)

The disposable PostgreSQL suite applies the **same complete guarded file supplied to the owner**, checks that its embedded migration source has not drifted, refuses repeat application, and verifies Auth/owner and journal hashes before committing. It replays the old version5 restore/API fixture after the upgrade and round-trips schema8 into a fresh transaction-local target. Hosted Supabase was not accessed or migrated.

New regressions cover one-month/forward edits after partial payments, earlier-month preservation, single-occurrence cancellation, idempotent series stops, corrections while stopped, one-month restoration without series restart, accidental-draft deletion, recurring-income actual receipts, virtual card forecast removal, selected posted-due cancellation, actual installment refunds/remaining-plan cancellation, approved/paid wishes, independent association payouts, historical payment deduplication, distant restored card-plan closure guards, zero-debt card closure after stopping plans, failed correction rollback, balanced journals and owner denial. The old association fixture is seeded **before** 008; new association creation is intentionally rejected in favor of ordinary recurring obligations and independent income.

The real PostgreSQL/PostgREST mobile browser test also fully pays a new contribution, stops it, checks the following month, restores/edits/cancels only one month, checks a later month stays stopped and verifies the original payment remains. Login uses a synthetic local Auth identity; this is not hosted Supabase or Windows/iPhone verification.

Manual next step: apply `supabase/checks/008-complete-transaction.sql` once after successful 007, then run the eight lifecycle readiness checks. Use [UNIVERSAL-LIFECYCLE.md](docs/UNIVERSAL-LIFECYCLE.md) for the Windows trial. No hosting, environment, Auth or PWA configuration changes were made.

The legacy reports API now derives its expected totals and monthly salary Safe to Spend from the same managed salary snapshots. Its cashflow projects only unpaid amounts from current ledger cash, includes prior overdue costs once, honors cancellations/stops, and keeps posted card payments on their due dates. Actual accounting income/expenses and net worth remain ledger-based. Unknown card schedules produce an unavailable projected balance, never a fictional zero. SQL tests compare report/dashboard totals and the exact cashflow delta after stopping a partially paid item.

## Bilingual allocation and cleanup verification (009)

643 Arabic/English message pairs cover current and legacy screens, Smart Add, validation, recovery, confirmations and empty states. Unit checks require both translations for every key and verify localized exact minor-unit currency, Cairo dates, month names and numbers. Browser tests switch Arabic→English→Arabic, assert RTL/LTR, verify the neutral black dark background, follow system appearance, reload saved preferences and verify the default Debit method without financial writes. User-entered financial titles are retained, not translated.

Cash/Debit/Bank planning uses the established immediate-expense ledger path; legacy visa remains credit. New database checks cover the 28,000−8,000−6,000=14,000 salary allocation example, partial/full confirmations, idempotent withdrawals as transfers, atomic split payment failure, method changes affecting only unpaid portions, forward edits retaining channels, ordinary debit never creating card debt, credit repayments reserved once in their due month, legacy installment payment methods, compensating channel corrections, allocation reconciliation and unauthorized reads. The real local browser flow pays a Cash/Debit split and verifies a bank-to-cash withdrawal leaves the displayed salary projection unchanged. A first-card refresh timing issue found in this run was fixed and the full workflow rerun successfully.

The exact guarded 009 package was applied in disposable PostgreSQL, checked against its unchanged migration source, and refused repeat application. Cleanup defaults refused execution without backup verification and confirmation. The December closure fixture preserved a December-targeted payment entered earlier, its pre-December recurrence and future forecast, removed isolated November records and an unused old card, retained Auth/owner and every preserved row, then restored the removed financial data from schema9 backup. These are synthetic fixture results, not evidence of a hosted cleanup or of recoverability of the owner's private backup.

Actual hosted cleanup status: **not inspected, not previewed against real records, not executed**. No hosted credentials are available. Run `supabase/checks/december-cleanup-preview.sql` manually after 009; inspect exact preserved/deleted rows, verify a fresh full database backup through a separate test restore, and explicitly confirm the reviewed fingerprint before considering the guarded apply file. See [DECEMBER-CLEANUP.md](docs/DECEMBER-CLEANUP.md). Migrations 001–008, authentication, existing environment/hosting and PWA configuration are unchanged. No Notion data was imported or deployment performed.

Additional cleanup regressions verify that retained December contracts keep original principal journals and liability, retained cards keep independent ledger movements predating credit-event tracking, and funded legacy envelopes keep their shared cash locations. Preview fingerprints include the exact preservation/deletion decisions as well as the underlying financial snapshot.

## Earlier experimental financial reset (historical)

This describes an earlier one-time experimental reset, not authorization to delete current finances. The current release preserves all data. `supabase/maintenance/reset-authorized-user-finances.sql` was executed against a disposable PostgreSQL database populated through the actual migrations/RPCs with two users and nonempty data in all 21 financial tables. `bash scripts/test-full-reset.sh`: **37 PASS assertions**.

The tests verify correct refusal for ambiguous ownership and unfamiliar user-owned tables; complete rollback and journal-trigger restoration for a cross-user FK conflict; a final committed result with all 21 owner tables empty; unchanged Auth/password hashes, authorized owner, integration state and every other user's exact financial rows; empty December and future recurrence/dashboard/report reads; compatibility adapters not rebuilding old data; and the same authenticated owner creating a new account explicitly afterward. The SQL additionally verifies permanent schema/function/grant/trigger/policy signatures before committing. No frontend, hosting, environment, Auth configuration or migration changes were made. The owner later reported a successful hosted reset. That result was reported by the user, not independently verified here.


## Credit card workflow 3.6.0

Local verification for the additive 011 upgrade: typecheck and production build passed; **47 unit tests**, **13 mobile/PWA fixture tests**, **2 complete mobile workflows against actual local PostgreSQL/PostgREST**, **32 credit database PASS assertions** (including upgrade preservation and existing Auth/notes/legacy statement results), and the existing **32 notes database PASS assertions** passed. Seven credit readiness checks passed on the disposable database. Tests cover creation, amount/description/date/category/notes edits, unpaid reversal, protected closed-statement corrections/refunds, installment rounding/explicit charges/rescheduling/termination, actual full/partial/excess payments, payment reversal, stale edits, response-loss retries, rollback, authorization and reconciliation. See [CREDIT-WORKFLOW.md](docs/CREDIT-WORKFLOW.md).

All database tests use disposable synthetic records. No hosted financial records were changed or reset. Hosted migration 011 and subsequent verification against the owner's actual records require manual SQL Editor access. Browser tests emulate an iPhone in Chromium and do not independently verify physical Safari/iPhone behavior. Cloudflare deployment verification is a separate public-build check, not financial-database verification.
