import { ItemNotes } from "../../components/ui/ItemNotes";
import { t as tr } from "../../lib/i18n";
import { Icon } from "../../components/ui/Icon";
import {
  displayMoney as M,
  type SalarySnapshot,
  type SmartIntent,
} from "./model";
export function Allocation({
  data,
  onAdd,
}: {
  data: SalarySnapshot;
  onAdd: (i: SmartIntent) => void;
}) {
  const a = data.allocation;
  if (!a) return <p className="notice">{tr("newMigration")}</p>;
  const groups = [
    [
      "cash",
      "cashRequired",
      a.cash_planned_minor,
      a.cash_paid_minor,
      a.cash_required_minor,
    ],
    [
      "debit",
      "debitRequired",
      a.debit_planned_minor,
      a.debit_paid_minor,
      a.debit_required_minor,
    ],
    [
      "bank",
      "bankRequired",
      a.bank_planned_minor,
      a.bank_paid_minor,
      a.bank_required_minor,
    ],
  ] as const;
  return (
    <section className="panel allocation-panel" aria-label={tr("allocation")}>
      <div className="section-head">
        <div>
          <span className="eyebrow">MY MONEY</span>
          <h2>{tr("allocation")}</h2>
        </div>
        <Icon name="allocation" size={26} />
      </div>
      <p className="muted small">{tr("allocationNote")}</p>
      <div className="allocation-grid">
        {groups.map(([channel, label, total, paid, remaining]) => (
          <details key={channel} className="allocation-card">
            <summary aria-label={tr(label)}>
              <Icon name={channel} />
              <span>{tr(channel)}</span>
              <strong>{M(remaining)}</strong>
            </summary>
            <dl>
              <div>
                <dt>{tr("planned")}</dt>
                <dd>{M(total)}</dd>
              </div>
              <div>
                <dt>{tr("paid")}</dt>
                <dd>{M(paid)}</dd>
              </div>
              <div>
                <dt>{tr("outstanding")}</dt>
                <dd>{M(remaining)}</dd>
              </div>
            </dl>
            {a.lines
              .filter((l) => BigInt(l[`${channel}_minor`]) > 0n)
              .map((l) => (
                <div className="due-line" key={l.series_id}>
                  <div className="grow">
                    <span>{l.title}</span>
                    <ItemNotes
                      entity={
                        data.items.some((i) => i.series_id === l.series_id)
                          ? "salary_rule"
                          : "schedule"
                      }
                      id={l.series_id}
                    />
                  </div>
                  <b>{M(l[`${channel}_minor`])}</b>
                </div>
              ))}
            {channel === "bank" && BigInt(data.card_commitment_minor) > 0n && (
              <div className="due-line">
                <span>{tr("m122")}</span>
                <b>{M(data.card_commitment_minor)}</b>
              </div>
            )}
          </details>
        ))}
      </div>
      <div className="allocation-total">
        <span>{tr("plannedOutflows")}</span>
        <strong>{M(a.total_planned_minor)}</strong>
      </div>
      <div className="allocation-total">
        <span>{tr("projectedRemaining")}</span>
        <strong
          className={
            BigInt(a.projected_remaining_minor) < 0n ? "negative" : "positive"
          }
        >
          {M(a.projected_remaining_minor)}
        </strong>
      </div>
      {BigInt(a.projected_remaining_minor) < 0n && (
        <p role="status" className="notice">
          {tr("exceedsIncome")}
        </p>
      )}
      <p className="muted small">{tr("incomeStatus")}</p>
      <button onClick={() => onAdd({ type: "withdrawal" })}>
        <Icon name="transfer" size={18} />
        {tr("withdrawal")}
      </button>
    </section>
  );
}
