# My Money 2.0.0 — validation evidence

Scope is the user's supplied Phase 1 and Phases 2–5 requirements. See `docs/PRD.md` for implemented behavior and decisions requiring owner review. Phases were implemented and checked sequentially in the existing repository; this is not a new application or a reset of the hosted database.

| Check                                | Result                   | Actual scope                                                                                                                                                                |
| ------------------------------------ | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vitest                               | **29 passed**            | Exact minor units/Arabic digits, large bigint display, Cairo winter/summer month boundaries, environment safety, backup checksum and CSV injection defense                  |
| Full phase PostgreSQL suite          | **79 assertions passed** | `npm run test:phases`, real PostgreSQL 17, actual migrations 001–005, test-only Auth role/UID shim                                                                          |
| Current application readiness        | **14 checks passed**     | New-table RLS/read permissions, no direct client writes, internal helper restrictions, balanced journals, schedule/envelope reconciliation                                  |
| Original database/provisioning suite | Passed                   | `npm run test:integration`, original ledger/RLS tests, concurrent idempotency, owner provisioning repeat safety and second-owner denial                                     |
| Playwright                           | **5 passed**             | iPhone-sized Chromium viewport; compiled configured application with isolated financial HTTP fixtures, uncertain-response recovery, and compiled offline shell/cache checks |
| TypeScript                           | Passed                   | Strict `tsc --noEmit`                                                                                                                                                       |
| Production builds                    | Passed                   | Unconfigured shell plus strict `build:trial` with explicitly synthetic public fixture settings; includes versioned service worker                                           |
| Secret scan                          | Run before push          | Committed source/index only; real Notion review data remains outside the repository; no `.env*` files are tracked                                                           |

## Sequential evidence

- Phase 2, commit `d94ba4c`: original ledger regressions plus planner tests, unit/type checks and browser navigation checks passed before Phase 3.
- Phase 3, commit `3f2b93f`: debt/receivable/installment/association/card accounting and UI regression checks passed before Phase 4.
- Phase 4, commit `e18cd43`: exact dashboard/report/forecast outputs, unit/type and browser regression checks passed before Phase 5.
- Phase 5 adds reviewed imports, complete owner-scoped export/append-only restore, durable request resolution, more financial regression cases, and production-build module UI tests. The final full suite reruns all earlier phase tests.

## Financial and security scenarios exercised in PostgreSQL

Balanced journals; asset openings including zero; income/expense; cash-asset transfers; reconciliation; exact and concurrent retries; idempotency mismatch; incomplete journal rejection; injected entry failure rollback; anonymous/unapproved/cross-owner read and write denial; no direct client ledger writes.

Planner funding creates no expense; partial spending consumes reserve once; income receipt reconciliation; fund release; overfunding denial; tracked purchase priorities; overdue direct obligations; duplicate-safe rollover; recurrence base not compounding carried surplus; reserve conservation and owner isolation.

Borrowing/lending and principal settlement avoid false income/expense; existing debts do not fabricate cash advances; installment expense is recognized once; schedule amounts and month-end dates reconcile exactly; association early payout correctly leaves a negative net contribution position; card purchase/repayment/statement calculations avoid duplicate expenses and same-day repayment deductions; invalid origination leaves no partial contract. Positive card issuer credits are assets in net worth, not cash.

Safe-to-spend components, net worth, recognized surplus, future recurrence/principal cash forecast, report pagination and unauthorized analytics denial. A committed Phase 1 ledger/account/authorized-owner sentinel is checked after every migration to verify additive preservation.

Reviewed import staging creates no plan or expense until Apply; repeated batch/source application creates no duplicate plan; unreviewed data is rejected. Full snapshots are restored into a fresh disposable target, including debts, receivables, installments, associations, paid schedules, statements, plans and provenance. Repeated restore is stable; altered checksum, conflicting existing records and cross-owner injection fail without overwriting data. Uncertain committed requests resolve to confirmation; cancelled uncommitted keys cannot post late. Export/import/resolution ownership checks remain enforced.

The restore fixture uses a transaction-local TRUNCATE only in the disposable Docker database to simulate an empty target. **No production migration or application RPC deletes/resets financial records. Never run these fixture scripts on the hosted database.**

## Browser scenarios

The financial workflow projects now build the real configured application using a synthetic publishable key and intercept its Supabase HTTP requests. No real credential is present. Tested UI paths include sign-in; account opening; income/expense/transfer with retry; account/history display; all tabs/themes; planner create/fund/partial spend; obligation create/partial settlement; card repayment and statement creation; Notion review acknowledgement, separate staging and Apply; JSON download/checksum, restore acknowledgement; reports; and resolving an uncertain committed request after page reload without duplicate submission.

The unconfigured production shell test verifies manifest, precached JS/CSS, offline reopening and absence of authenticated API responses in Cache Storage. A mobile viewport is **not** physical iPhone verification. HTTP fixtures are **not** real hosted Authentication/PostgREST integration.

## External work still pending

1. Apply new migrations **002–005**, in order, to the existing Supabase project using an administrative session. Preserve foundation 001 and the existing Auth user/allowlist. Run both readiness SQL scripts afterward. No hosted administrative connection was provided here; hosted migrations were not executed by the agent.
2. The Notion connector read the active Monthly Supplies saved view and returned **14 candidates**, with no remaining page. A private review JSON is at `/workspace/work/my-money-notion-review.json`, outside Git. Source pages were not modified. **Those real records have not been reviewed or applied to hosted Supabase.** The source's Total Value formula is unsupported by the available fetch tool; candidate Sale Price, EGP interpretation, Visa/debt mapping and completed-history handling require explicit review.
3. Exercise real hosted Auth/PostgREST and owner workflows after the schema upgrade. No success is claimed for those external flows, a physical iPhone, or production deployment. Hosting, domains and installation were outside this development task.
4. Review the provisional financial policies in `docs/PRD.md`: safe-to-spend horizon/priorities, overspending and global reserves, rollover behavior, installment interest/association fees, statement reconciliation, Notion mapping and restore portability. Unprovided policies are not represented as approved.
