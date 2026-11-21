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
}: {
  data: SalarySnapshot;
  onAdd: (i: SmartIntent) => void;
}) {
  const a = data.allocation;
  if (!a) return <p className="notice">{tr("newMigration")}</p>;
  const cardTotal = BigInt(data.card_commitment_minor),
    cardRemaining = BigInt(data.card_outstanding_minor);
  const legacyTotal = BigInt(a.bank_planned_minor) - cardTotal,
    legacyPaid = BigInt(a.bank_paid_minor) - (cardTotal - cardRemaining);
  const groups = [
    {
      channel: "cash",
      label: tr("cash"),
      total: BigInt(a.cash_planned_minor),
      paid: BigInt(a.cash_paid_minor),
      remaining: BigInt(a.cash_required_minor),
    },
    {
      channel: "debit",
      label: tr("debit"),
      total: BigInt(a.debit_planned_minor),
      paid: BigInt(a.debit_paid_minor),
      remaining: BigInt(a.debit_required_minor),
    },
    ...(data.profiles.length || cardTotal > 0n
      ? [
          {
            channel: "credit",
            label: "Credit",
            total: cardTotal,
            paid: cardTotal - cardRemaining,
            remaining: cardRemaining,
          },
        ]
      : []),
    ...(legacyTotal > 0n
      ? [
          {
            channel: "bank",
            label: tr("legacyChannel"),
            total: legacyTotal,
            paid: legacyPaid,
            remaining: legacyTotal - legacyPaid,
          },
        ]
      : []),
  ];
  return (
    <section className="panel allocation-panel" aria-label={tr("allocation")}>
      <div className="section-head">
        <h2>{tr("allocation")}</h2>
        <Icon name="allocation" size={26} />
      </div>
      <p className="muted small">{tr("plannerMethodNote")}</p>
      <div className="allocation-grid">
        {groups.map((g) => (
          <details key={g.channel} className="allocation-card">
            <summary aria-label={g.label}>
              <Icon
                name={
                  g.channel === "credit"
                    ? "card"
                    : g.channel === "cash"
                      ? "cash"
                      : "debit"
                }
              />
              <span>{g.label}</span>
              <strong>{M(g.remaining)}</strong>
            </summary>
            <dl>
              <div>
                <dt>{tr("planned")}</dt>
                <dd>{M(g.total)}</dd>
              </div>
              <div>
                <dt>{tr("paid")}</dt>
                <dd>{M(g.paid)}</dd>
              </div>
              <div>
                <dt>{tr("outstanding")}</dt>
                <dd>{M(g.remaining)}</dd>
              </div>
            </dl>
            {g.channel === "credit" ? (
              <p className="small">{tr("m122")}</p>
            ) : (
              a.lines
                .filter(
                  (l) =>
                    BigInt(
                      g.channel === "cash"
                        ? l.cash_minor
                        : g.channel === "debit"
                          ? l.debit_minor
                          : l.bank_minor,
                    ) > 0n,
                )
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
                    <b>
                      {M(
                        g.channel === "cash"
                          ? l.cash_minor
                          : g.channel === "debit"
                            ? l.debit_minor
                            : l.bank_minor,
                      )}
                    </b>
                  </div>
                ))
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
    </section>
  );
}
