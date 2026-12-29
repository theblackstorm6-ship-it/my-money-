import { Disclosure } from "../../components/ui/Disclosure";
import { t as tr } from "../../lib/i18n";
import { displayMoney as M, type SalarySnapshot } from "./model";

/** Advanced, read-only explanation of how the credit figures relate. Collapsed by default. */
export function CreditReconciliation({ data }: { data: SalarySnapshot }) {
  const r = data.credit_reconciliation;
  if (!r) return null;
  const rows = [
    ["paTotalDebt", r.total_debt_minor],
    ["paScheduled", r.scheduled_minor],
    ["paMonthAllocated", r.allocated_to_month_minor],
    ["paMonthRemaining", r.remaining_planned_minor],
    ["paActualMonth", r.actual_paid_this_month_minor],
    ["paUnallocated", r.unallocated_payment_minor],
  ] as const;
  return (
    <Disclosure
      label={tr("paReconciliation")}
      className="panel credit-reconciliation"
    >
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{tr(label)}</dt>
            <dd>{M(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="small muted">{tr("paReconcileNote")}</p>
    </Disclosure>
  );
}
