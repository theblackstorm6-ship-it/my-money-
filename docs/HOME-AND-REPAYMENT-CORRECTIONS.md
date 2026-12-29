# 3.11.0 — monthly funding and recorded repayment corrections

## Financial definitions

The Home header has four compact figures. Cash and Debit/Visa partition the monthly funding plan. Credit is a **subset of those funding methods**, labelled as such, and must never be added again. Remaining is the existing approved forecast's income after unique commitments; actual payments do not deduct that plan a second time.

Migration 015 adds a stable, owner-scoped, read-only snapshot wrapper. It does not change the existing forecast engine, ledger, historical records, payment allocations, statement balances, authentication or export format. It keeps the original API signature. The previous snapshot becomes private; no grants to anonymous callers are added.

- Cash includes direct planned Cash commitments and the Cash-funded portion of card repayments allocated to selected-month dues.
- Debit/Visa includes direct Debit and legacy bank commitments, plus the card funding remainder. The existing planner defaults unpaid/unallocated-to-purchase credit funding to Debit. There is no new funding-method setting.
- Credit is the existing backend `card_commitment_minor`: selected-month scheduled obligations after the existing refund/statement rules, not total card debt or remaining unpaid dues.
- Cash + Debit equals the existing allocation's unique monthly commitment total. Credit is already included, not a third additive expense group.
- A cross-month payment is attributed to its due month using its allocation, not its entire amount or payment month. Unallocated actual payments remain visible in the existing repayment tools and do not silently create a second planned expense. Actual cash paid outside the plan remains available in history; the header is a plan, not a bank balance or cashflow ledger.
- Existing statement/refund adjustments are preserved. Cash attribution is capped to each adjusted gross due. The Cash attribution left after a cancelled payment returns to the unpaid Debit default; that is a planning reclassification, not an actual Debit payment.

## Safe correction flow

Cards now has a visible **Recorded repayments this month** list using the selected month's snapshot. It lists each real repayment once across all cards, with its financial date, funding method, amount and genuine recorded time when supplied. Each active row has Edit and Cancel actions; reversed rows remain in the list as cancelled. For other months, select the original financial month. The complete paginated history, sort and audit/correction tools remain available.

Opening either action fetches the actual owner-scoped record before displaying a form. Cancellation displays the selected amount/date and explains the effect: reversing app debt reduction and reopening linked dues does not cancel a bank transfer. An explicit checkbox and confirmation submit are required. Nothing is automatically cancelled because its amount resembles EGP 155.

The existing backend handles cancellation through `credit_workflow_command`, with a current fingerprint, owner lock, idempotency key, balanced journal reversal and cancelled event state. Original event timestamps and allocation audit rows remain. Cancelled payment applications no longer settle purchases. Closed statement originals and included-payment references are not rewritten. Computed outstanding amounts follow existing statement rules.

For payments with selected purchase allocations, edit permits name/category/notes changes. Amount/date/funding changes remain protected by migration 014. The form makes those fields read-only and offers Cancel so the user can explicitly reverse and record the corrected real payment. This preserves history instead of silently reallocating or altering a posted repayment. Legacy FIFO repayment corrections still use the existing replacement workflow.

## Production investigation limit

No authenticated production financial data was available or accessed. The reported approximately EGP 155 cannot be classified as real, duplicate or accidental from source code or amount alone. Existing current-month snapshots aggregate active `credit_events` of kind `repayment` by actual effective date; these are not planning placeholders. Whether the user actually paid the bank requires the user's confirmation against bank evidence.

The optional [recorded repayment diagnostic](../supabase/checks/recorded-repayments-diagnostic.sql) is read-only and lists the current Cairo month's actual event IDs, timestamps, funding methods, cancellation/reversal state, linked allocations and same-amount/date candidate counts. Matching amount/date alone does not prove duplication. It refuses projects with multiple authorized owners rather than guessing. Keep its output private. It does not cancel anything.

## Manual database steps — existing Supabase project only

1. Open the existing project's SQL Editor. Run the full [home funding preflight](../supabase/checks/home-funding-preflight.sql). All five rows must be true. If not, stop and keep the exact error/check name.
2. Review and run the full [015 migration](../supabase/migrations/202612050015_home_funding_summary.sql) in a new query. It starts with BEGIN and ends with COMMIT, and refuses repeat application. Do not run a reset or change Auth. It only changes function definitions/permissions and does not write financial records.
3. Run [home funding readiness](../supabase/checks/home-funding-readiness.sql). All six rows must be true.
4. Reopen/refresh the app. Cash and Debit will populate from the same backend snapshot as Credit and Remaining. Before 015 is applied, the UI shows dashes for Cash/Debit and a short update notice; it does not fabricate their funding totals. Credit, Remaining and repayment correction tools remain usable with 014.

No new environment variables, credentials, user provisioning, hosting changes or export conversion are required. Migration 015 has been tested on disposable local PostgreSQL; it is **not applied to hosted Supabase by this release**.
