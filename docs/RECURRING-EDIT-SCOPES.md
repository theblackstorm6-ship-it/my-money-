# Release 3.9.0 — recurring obligation editing

## Root cause

Smart Add defaulted `scope` to `month`. Old month edits stored a full copy of the selected rule in `salary_overrides`, so inherited values could shadow a later template change. The old forward handler archived/replaced future rule versions and cleared most of the selected month's patch. It did not reconcile other monthly overrides field by field. The notes wrapper could also delete future note overrides while processing a full form, even when the note was not actually changed.

## Editing contract

Recurring obligations (including existing records) show three visible radio options. **Forward is the default.** The financial fields continue to use existing ledger/forecast APIs; no payment, transaction, card balance or installment posting is rewritten by this feature.

- **This month only:** sparse field changes for the selected eligible occurrence. The template and other months stay unchanged.
- **This month and all future months:** split a version at the effective boundary if necessary, then update only changed fields across all affected active future versions. Future months need not exist physically. Earlier values stay unchanged; internal version end dates may close at the new boundary.
- **Entire series:** all eligible current/future occurrences, starting at the first active month on or after the current **Africa/Cairo** month, even if an additional later month is selected. **Every past month is treated as historical and preserved, even if unpaid.** This conservative eligibility rule is shown in the preview; financial corrections remain in payment history.

Partially paid, fully paid, completed, cancelled and stopped occurrences are protected in every scope. A selected paid month may initiate a forward edit, but its own recorded plan stays unchanged. Protected future months retain their original resolved metadata, amounts, methods and notes using month pins; payment/journal snapshots are never updated. A stopped future template is split off with its original fields, not reactivated. A protected month-only edit is refused atomically.

The form sends actual changed values, not an instruction to overwrite every form property. Category is now an optional independent field (existing rows remain null); old icon-based categories and icons remain intact.

## Future customizations

Two explicit policies are previewed:

1. **Apply edited fields to conflicting overrides** (default): only the edited keys are removed from overlapping unpaid monthly patches so the new template values take effect. Unedited names, icons, other fields, cancellation/stop flags and unrelated notes stay intact. Future rule versions keep their unedited properties too.
2. **Keep future month overrides:** future patches remain exceptions. The selected eligible month still takes the requested edit. Notes follow the same policy; explicit empty notes support clearing.

Only changed notes are written. Notes-only edits do not create new financial rule versions. Protected resolved notes are preserved; a normal forward note does not need a redundant month note. The selected occurrence receives a month note only when needed to override an intervening preserved customization.

## Preview and backend integrity

The first submit requests `recurring_edit_preview`; it does not mutate data. The preview shows the inclusive range, finite end/stop or unlimited future, changed fields, affected version count, protected months with reasons, and overlapping overrides/notes. A second explicit confirmation calls `recurring_edit_command` with the preview token and selected scope/policy. Form edits invalidate the preview. The due-date calendar cannot silently move the scope anchor into another month.

The backend checks ownership, serializes mutations by owner, recomputes the preview and rejects stale tokens. Same-key retries return the original result before checking a now-stale token; no duplicate identities or versions are created. Invalid edits roll back the whole transaction. Legacy `salary_command` callers editing recurring obligations or their notes are adapted to the same safe engine and their original idempotency signature is preserved; omitted scope means forward. Standalone recurring-note edits in the updated UI also use the full scoped editor. Unrelated posting APIs retain their behavior.

The token is an opaque digest of the request, current Cairo month and owner-scoped financial state. A concurrent change elsewhere in the owner's finances can require a fresh preview. This is deliberately conservative; no state/credentials are exposed by the token.

## Safe manual production upgrade — not executed by the implementation tools

1. Keep a recent private backup/export. Use the **existing Supabase project**; migration 012 is the prerequisite.
2. In SQL Editor, copy **all** of `supabase/migrations/202611210013_recurring_edit_scopes.sql`, from its first comment through `COMMIT;`. Run it once. No placeholders, data resets or Auth/config changes. It adds one nullable category column and scoped RPC/compatibility functions. Existing financial rows are not converted or deleted.
3. Run the complete **read-only** `supabase/checks/recurring-edit-readiness.sql`. All eight checks must pass. If any fail, stop and report the error; do not reset data or rerun fragments. In particular, pre-existing overlapping rule ranges require review, not silent repair.
4. Reopen the existing PWA online. Version 13 capability enables the new editor. Before the migration, recurring editing is explicitly gated with an upgrade message, while income, payments, cards and nonrecurring workflows remain available. Do not assume publishing the frontend applies SQL.
5. Edit an unpaid recurring item, check the default Forward option, preview, confirm, and inspect the following month. Paid/history exceptions should retain their previous values.

Export/restore version 13 preserves categories, rule versions, overrides and notes. Older supported backups remain readable, with existing conflict checks. No reset tooling is invoked against production. Existing Supabase Auth, RLS, environment and deployment configuration remain unchanged.

## Verification

`npm test`, `npm run typecheck`, `npm run build`, `npm run test:e2e`, `npm run test:recurring`, existing SQL suites and `npm run test:salary:live`. PostgreSQL tests cover each scope, old records, future versions, conflicting month patches under both policies, notes, protected paid/history/cancelled/stopped months, recurrence off/resume, future generation, Debit and Credit forecasts, stale/failed/repeated requests, ownership and backup. Upgrade fixtures compare every old financial row and Auth user across migration 013. Browser contracts verify three visible options, Forward default, preview-before-write, exact RPC scope, Arabic/English and narrow screens. A separate owner in the real PostgreSQL/PostgREST browser suite exercises month/forward/series editing, paid exceptions, notes, future forecasts and reload persistence.

Local SQL validation can use embedded PostgreSQL/PGlite in a temporary workspace when Docker cannot allocate disk; the standard GitHub Actions suite remains real PostgreSQL 17/PostgREST. Physical iPhone/Safari and hosted migration application are not claimed without actual verification.
