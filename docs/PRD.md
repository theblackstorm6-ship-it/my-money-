# Current direction — release 3.9.0

[Recurring edit scopes](RECURRING-EDIT-SCOPES.md) supersedes the earlier month-default recurring editor. Three visible scopes, Forward default, two explicit future-override policies, server-backed impact preview and atomic confirmation protect all history and paid/completed records. Entire series means eligible current/future months; every prior Cairo month is preserved. Optional category is stored independently. This release never resets user data; historical reset instructions do not authorize a reset for this task.

# Current direction — release 3.8.0

[Product polish and reset specification](FINAL-POLISH-RESET.md) adds 168 bundled icons, bilingual category/search/recent choices, 12 explicit-confirmation templates, monthly review and nonblocking duplicate advice. Icon/category persistence reuses the existing emoji identifier; categories are derived from the chosen icon. Cash/Debit/Credit planning, effective-dated rules, notes and the accounting model remain unchanged. The owner explicitly authorizes deleting all of their financial records only after a verified deployment. Hosted deletion is pending manual administrator execution, never inferred from publishing SQL. No migration 013 or new association system is introduced.

# Current direction — release 3.7.0

The app is a salary and obligations planner, not a replacement expense tracker. [Salary-planner implementation and migration 012](SALARY-PLANNER.md) supersedes the everyday wallet/account/transfer workflows described in earlier sections. Cash, Debit and Credit are payment methods. Existing accounts and historical ledger APIs remain for compatibility, with read-only journal history in Settings. New confirmations can use internal non-asset method clearing, without opening balances or fabricated funding. No existing financial rows, Auth or integration settings are rewritten by this migration. Native calendar selection derives recurring billing days/month offsets and shows the selected weekday in Arabic/English. This remains subject to actual iPhone OS picker behavior.

# My Money — current implemented requirements

Application 3.3.0. Current scope is the user's **Full App Redesign & Implementation** request. It supersedes the former expense-tracker navigation and manual month rollover. Earlier accounting/integration structures remain available; unprovided policies below are implementation choices, not additional approved requirements.

## Product and persistence

Salary Forecast & Credit Card Planner; Arabic RTL, iPhone-first, four tabs (Home, Budget, Cards, Wishlist), persistent central Add, header Settings and due notifications, light/dark themes, safe-area spacing and native modal forms. Home opens next month in Africa/Cairo; every month has an independent surplus. Existing PWA manifest/service-worker/standalone configuration remains. No financial API response is precached.

Existing Supabase project, login, authorized owner, environment contract, RLS model, ledger and repository are preserved. Migration 006 is additive. All important planner/card state lives in owner-scoped PostgreSQL tables; authenticated clients cannot write those tables directly. Commands use existing per-user transaction locking and idempotent operation requests. Actual balances come from the ledger, not browser arithmetic.

## Forecast and monthly budget

- Income: recurring base salary, one-month overrides, bonuses/incentives/additional income, expected versus manually confirmed actual receipt, including a zero receipt without a false journal. Estimates remain available after confirmation.
- Obligations: recurring/one-time, essential/optional, individual emojis, Cash/Visa/Credit methods, virtual future occurrences, month-only overrides and effective-dated forward versions. Distinct same-title items retain separate identities.
- Partial payments leave a remainder; Paid displays receipts and permits compensating reversals. Paid-month snapshots freeze history. Cash spending above estimate is allowed and reduces the forecast by actual spending; the estimate is retained.
- `remaining salary = effective income − effective essential cash costs − effective optional cash costs − card commitments due this month`.
- `effective income/cash cost = actual paid/received + expected amount not yet settled`. Confirming income settles the whole expected income item at the entered actual amount. A cash partial expense settles its amount; an overrun settles the remaining estimate and retains the larger actual cost.
- Card commitments include already paid and unpaid amounts in their original due month. Card repayment reduces outstanding debt without increasing forecast salary. No cash-asset balance or previous surplus is silently added to salary.
- Global optional buffer reduces safe-to-spend. An unconfigured pre-existing card liability makes safe-to-spend unknown until reviewed. Unknown values are never presented as zero.
- Overdue items remain in their original month and appear separately; they are not deducted again in a later month's forecast. Upcoming seven-day and overdue notifications are in-app, not push messages.

## Cards and statements

Multiple manual profiles: bank/name, limit, current available credit on first configuration, closing day, due day, due-month offset, opening debt due date, advance fixed fees/percentage and known interest. No bank integrations or automatic interest assumptions.

- Inclusive statement cutoff: a purchase on closing day belongs to that statement; later purchases belong to the next one. Due day is clamped to the actual month's end, then the configured offset applies. A due date before purchase is rejected. Manual first-due overrides are supported.
- Visa means a single card charge; Credit means installments on the selected card. No inference from card brand or Notion labels is made.
- Purchases recognize an expense/liability once; equal installment schedules use integer division with remainder in the last installment. Repayment is cash→card transfer, never another expense.
- Availability is credit limit plus signed server ledger balance. Editing billing rules/limit does not overwrite current debt, payments or existing posted schedules. Future virtual purchases use current rules.
- Initial used credit is an equity-offset opening liability, not new spending. Unallocated opening debt stays visible and due once. Existing installments can be allocated from it without a new expense. Explicit links to old installment contracts reclassify their remaining liability, copy original unpaid dates, exclude the duplicate old projection and block payment through the old API until the mapping is reversed.
- Recording a planned card purchase creates the real purchase and replaces its virtual forecast. An already recorded same-card/same-amount purchase may be linked instead, with no second journal. Reversing an accidental link unlinks the plan and preserves that pre-existing purchase.
- Repayments allocate oldest dues first, including nominated opening debt. Partial/full repayments preserve original monthly commitments and paid history. Excess repayment requires explicit acknowledgement and becomes issuer credit, not income.
- Refunds reduce unpaid dues first; already paid installments remain fixed. Excess refund becomes issuer credit that offsets future unpaid card dues. Refunds never become salary income.
- Corrections adjust remaining future installments only, preserving paid and prior-due portions. Original rows remain, with reschedule applications and appended schedules. Principal changes create the appropriate ledger delta. Opening allocations permit rescheduling but not changing principal.
- Cancellation uses inverse journals, including separate advance principal/fee journals and linked corrections. Dependent refunds must be reversed first. Repayments already made remain real cash payments/issuer credits. No financial record is deleted.
- Advances increase cash and card principal; configured fees/known interest recognize expense separately. No assumed 55-day grace or automatic compounding.
- Existing statement snapshots/reporting remain available in Settings; reversal-aware views preserve old integrations. New dues are the authoritative planner schedule, not a claim of bank reconciliation.

## Wishlist and Smart Add

Wishlist drafts do not affect plans. Read-only scenarios choose month, amount, cash/single-charge/installments, card and periods, and return effects for every resulting due month. Explicit approval saves those choices as an optional plan only. Unapprove is allowed only after any related payment is reversed.

Central Add reuses existing account/command/recovery logic and exposes only relevant fields: salary/additional income, obligation/optional plan, account, card configuration, purchase/installments, advance, repayment, existing opening allocation, wishlist, refunds/corrections/cancellation and buffer via contextual actions. Native dialog supports focus management and mobile scrolling.

## Data preservation and backups

Migration 006 creates salary rules/overrides/preferences/payments/wishlist and card profiles/events/dues/applications plus journal reversal links. Existing plans are mirrored by parent-chain identity; legacy payments remain linked. Old contracts, journal history, reporting and reviewed Notion import/export are retained under Settings. New reviewed legacy imports feed the planner through a server trigger. No real Notion import was performed.

Version 6 JSON backup includes all old/new domain rows with checksum, preview, explicit acknowledgement, owner verification and atomic append-only restore. Version 5 restore remains supported and synchronizes old plans. Conflicting IDs are rejected, never overwritten. Application backup excludes Auth credentials/administrative provisioning; PostgreSQL backup is required for full recovery. Old browser-only forecast data remains downloadable for review, not silently promoted to financial truth.

## Decisions and acceptance still requiring owner review

1. Confirm each bank's closing/due offset, holiday handling and first installment date. The current rule uses calendar days, not bank business-day calendars; explicit overrides handle exceptions.
2. Confirm your preferred meaning of Visa/Credit, the global buffer and FIFO repayment allocation. Multiple salaries should use additional recurring income; base salary has one active identity.
3. Review pre-existing available credit, opening due date and whether each old installment is actually included in that card balance. Linking is explicit to avoid inventing a bank relationship.
4. Advances use manually known fixed/percentage fees and known interest; automatic interest accrual, bank sync and push/background reminders are outside this implementation.
5. Current actual operations cannot be future-dated; use planned obligations/wishlist for future purchases. Paid history can be reversed, then re-entered; corrections cannot rewrite previous unpaid/paid dues.
6. Local browser drafts and Notion mappings require manual review. Existing funded-envelope history/reserves are preserved; the redesigned primary workflow is salary planning rather than envelope administration. Legacy reports use their original accounting/report policies, separate from the salary forecast formula.
7. Apply 006 after a verified backup, then validate hosted authentication/financial workflows and physical Safari/iPhone interactions. These external checks have not been claimed as complete.

## User-testing amendment — 18 November 2026

Migration 007 adds server-backed card visibility, nullable account/archive and wish/contract cancellation metadata, dedicated income reconciliation/history, safe month deletion/forward cancellation and correction actions. Confirmed journals remain as reversals/replacements; no actual hosted rows are silently removed. Expected income is labelled separately from income after actual receipt confirmation. Legacy collections remain identifiable separately from salary. Cards are optional, hidden navigation preserves central Add and can be restored, and closure is gated on settled balances/dues/plans. Backups use version 7 with restore compatibility for 5/6/7. See USER-TESTING-FIXES.md for the income diagnostic and exact local verification. The real source of the reported extra 4,000 EGP requires owner-scoped diagnostic results; it has not been guessed.

## Universal lifecycle update (008)

All financial rows expose Edit, Delete and Cancel/Stop actions. Drafts can be removed; confirmed money requires append-only reversal/correction. Recurring income and expense plans support month-only/forward edits, one-month cancellation, stopping from a selected month, restoring one occurrence and undoing a stop. Paid rows remain manageable. Forecasts include retained actuals and exclude cancelled unpaid portions.

Association contributions are ordinary recurring obligations; payouts are independent income. Historical associations are normalized through a compatibility adapter without changing journals or creating a new association system. Actual installment cancellation requires a real refund/cancellation and reconciles liability; stopping a forecast cannot erase a loan. Wishlist changes synchronize approved plans while preserving paid history. Schema8 backups retain lifecycle metadata and accept prior supported backups. See [implementation and manual test instructions](UNIVERSAL-LIFECYCLE.md).

The 008 report adapter replaces old plan-based projections with managed salary snapshots, while retaining ledger actuals/net worth and pagination. Cashflow projects unpaid amounts only, includes prior overdue costs once, and honors stops/overrides across all report months. Salary Safe to Spend is explicitly distinguished from current cash and accounting expense recognition. Unknown card schedules have unavailable projected balances.

## Bilingual UI, payment allocation and controlled cleanup (009)

Arabic remains the default; English uses LTR, localized Cairo dates, numbers and exact EGP currency. A complete typed message catalog covers Smart Add, settings, old ledger tools, confirmations, validation, recovery and empty states. Settings remember language, System/Light/Dark, a default Cash/Debit/Bank/Split channel and navigation. A coherent SVG icon system, accessible touch targets and neutral black dark surfaces modernize the existing product.

Cash/Debit/Bank channels extend the existing immediate-expense method. The historical visa code remains credit: no legacy data is guessed or reclassified. Confirmed receipts retain their channel; plan edits move unpaid amounts only. Split payments use one atomic owner-locked operation with idempotency. Withdrawals are Bank→Cash transfers without another expense or automatic obligation settlement. Home allocation is server-derived, distinguishes planned/paid/outstanding, reserves credit repayments once, and labels projected salary separately from actual balances.

December cleanup is an optional administrator workflow, never part of migration 009. Preview uses target month and directional relationship closure, conservatively retains December dependencies, earlier recurrence definitions, relevant complete card/contract histories, undated wishes and idempotency/settings. It provides exact proposed records and a snapshot fingerprint. Applying requires reviewed fingerprint, independently verified backup and explicit confirmation, then preserved-row/Auth/ledger checks. Hosted access is unavailable, so no actual preview counts or deletion are claimed. Full card/contract dependency retention and ambiguous undated wishes require owner review rather than heuristic deletion.

### Optional notes (release 3.5.0)

All supported financial entry forms include optional multiline notes. Cards and list rows show up to two lines with expansion, plus a metadata-only editor. Recurring notes support one month or the selected month forward, preserving earlier history. Notes use owner-protected Supabase persistence and version-10 JSON backups; migration 010 is required to enable writing. Existing financial calculations and authentication remain unchanged. See [UNIVERSAL-NOTES.md](UNIVERSAL-NOTES.md) for migration ordering and decisions.

### Credit reliability (3.6.0)

Simple card purchases and actual payments, audited edits/refunds/reversals, installment progress and merchant-confirmed termination, explicit bank statements and optional minimums, translated errors, stale-write protection and immediate data refresh. No automatic bank connection or inferred bank charges. Migration 011 adds backward-compatible APIs and nullable metadata; see [CREDIT-WORKFLOW.md](CREDIT-WORKFLOW.md) for safeguards, exact installation order, tested workflows and hosted verification limits.

## Credit repayment refinement (3.10)

Confirmed card payments can be internally allocated to selected purchases/individual installment dues, partially or in bulk. One real payment posts one journal; allocations never post money. Existing unallocated repayments can be explicitly allocated without another payment. The backend protects payment and due caps, owner identity, closed statements, original purchase dates and immutable recorded timestamps. History defaults to collapsed with server-side filtering and recorded/effective date sorting. The dashboard separates scheduled credit dues, due allocations, remaining plan, actual payment-month repayments and total card debt. See [precise rules and limitations](PURCHASE-REPAYMENTS.md).

## Simplified planner UI (3.10.1)

The primary Home screen shows income, commitments, remaining income and the next unpaid obligation. Cards show debt, remaining monthly dues and simple per-due repayment controls. Secondary accounting, statement, audit and legacy information stays in native disclosures. Smart Add keeps basic fields primary and retains mounted optional icon/recurrence/category/notes controls. Settings keeps appearance/language/text size and backup/restore primary. All existing financial commands and schema remain unchanged. See [screen audit and production reconciliation boundary](UX-SIMPLICITY.md).

## Release 3.11 — funding-first Home and recorded repayments

Home shows Cash, Debit/Visa including card funding, selected-month Credit dues (explicitly a subset of the funding methods) and the approved forecast's Remaining. Cash/Debit are a server-side read-only partition, including cross-month allocations; unpaid credit defaults to Debit. No extra expense is created by an actual repayment. Migration 015 is required for the new funding partition and must be reviewed/applied manually. Without it, only the two funding totals show dashes rather than guesses.

Cards exposes the selected month's real recorded repayments with Edit/Cancel actions, confirmation of the selected amount/date, and preserved original history. Selected-allocation repayments retain the 014 safeguard: metadata is editable; monetary/date/funding correction uses explicit cancellation and re-entry. No payment is cancelled automatically, including the reported approximately EGP 155. Production classification requires bank evidence and the optional read-only diagnostic. Closed statement originals remain unchanged.

## Release 3.11.1 — unpaid-first occurrence lists

Home, Budget, Cards and Income prioritize outstanding occurrences by due date, with overdue dates first and stable ID ties. Completed occurrences remain in a collapsed bilingual section with a count; cancelled items are separate. Partial amounts show the backend remainder. Credit installment dues and recurring months retain independent completion. Existing post-command refresh handles paid/reversed transitions without reload, and histories/notes/edit/correction controls remain available. This is frontend-only and adds no SQL migration.
