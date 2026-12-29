# Unpaid-first lists (3.11.1)

This release changes presentation only. It has no migration, financial command, allocation, balance or historical-date change.

Home prioritizes the next unpaid obligation, including backend-reported earlier overdue occurrences, and navigates to its month. Its completed-month summary is collapsed with a count. Budget uses one list across the selected month's obligations, legacy payable schedules and credit dues, ordered by due date with completed rows in one collapsed section. Income uses the same presentation. Cards classifies each individual installment due, never an entire purchase or recurring template.

The shared list component consumes backend `remaining_minor` values. Positive amounts stay unpaid/partial; settled occurrences move to **المدفوعات المكتملة / Completed Payments**. Cancelled/stopped obligations are separate from completed payments. Ties use stable identities; missing dates sort last. Partially paid rows show their outstanding amount. Completed rows keep their existing notes, edit/detail controls and access to payment reversal/history. Legacy paid schedules have no new settlement or debt-forgiveness buttons.

Lists are derived on every refreshed snapshot following existing commands. There is no browser-only paid state or optimistic financial balance. Completing or reversing a payment moves its occurrence without reloading the page. Existing audit/receipt/recorded-repayment lists remain histories; wishlist entries remain plans, not falsely classified as paid without backend settlement evidence. Future installments and other recurring months remain independent.

Unit tests cover stable due ordering, missing dates, zero/large integer values, partial balances, cancellation isolation, payment/reversal snapshots, installment/month isolation and Home overdue/completed separation. Existing real PostgreSQL/PostgREST mobile scenarios exercise full/partial/bulk credit settlement and full installment reversal. The salary scenario verifies recurring-month completion and payment reversal via the UI. Arabic/English narrow-screen and PWA regressions remain required. Physical iPhone validation is separate from browser emulation.
