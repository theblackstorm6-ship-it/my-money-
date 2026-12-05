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
  const home = data.home_summary;
  const debitRequired =
    BigInt(a.debit_required_minor) +
    (home ? BigInt(a.bank_required_minor) : 0n);
  const lineAmount = (line: (typeof a.lines)[number], channel: string) =>
    channel === "cash"
      ? BigInt(line.cash_minor)
      : channel === "debit"
        ? BigInt(line.debit_minor) + (home ? BigInt(line.bank_minor) : 0n)
        : BigInt(line.bank_minor);
  const groups = [
    {
      channel: "cash",
      label: tr("cash"),
      total: BigInt(home?.cash_minor ?? a.cash_planned_minor),
      paid: home
        ? BigInt(home.cash_minor) - BigInt(a.cash_required_minor)
        : BigInt(a.cash_paid_minor),
      remaining: BigInt(a.cash_required_minor),
    },
    {
      channel: "debit",
      label: tr("debit"),
      total: BigInt(home?.debit_minor ?? a.debit_planned_minor),
      paid: home
        ? BigInt(home.debit_minor) - debitRequired
        : BigInt(a.debit_paid_minor),
      remaining: debitRequired,
    },
    ...(data.profiles.length || cardTotal > 0n
      ? [
          {
            channel: "credit",
            label: tr("paCardCredit"),
            total: cardTotal,
            paid: cardTotal - cardRemaining,
            remaining: cardRemaining,
          },
        ]
      : []),
    ...(!home && legacyTotal > 0n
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
      {data.credit_reconciliation && (
        <div className="credit-reconciliation">
          <h3>{tr("paReconciliation")}</h3>
          <dl>
            {(
              [
                ["paScheduled", "scheduled_minor"],
                ["paMonthAllocated", "allocated_to_month_minor"],
                ["paMonthRemaining", "remaining_planned_minor"],
                ["paActualMonth", "actual_paid_this_month_minor"],
                ["paTotalDebt", "total_debt_minor"],
                ["paUnallocated", "unallocated_payment_minor"],
              ] as const
            ).map(([label, key]) => (
              <div key={key}>
                <dt>{tr(label)}</dt>
                <dd>{M(data.credit_reconciliation![key])}</dd>
              </div>
            ))}
          </dl>
          <p className="small muted">{tr("paReconcileNote")}</p>
        </div>
      )}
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
              <strong>
                {M(g.remaining)}
                <small>{tr("outstanding")}</small>
              </strong>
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
              <p className="small">{tr(home ? "hpCreditSubset" : "m122")}</p>
            ) : (
              a.lines
                .filter((l) => lineAmount(l, g.channel) > 0n)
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
                    <b>{M(lineAmount(l, g.channel))}</b>
                  </div>
                ))
            )}
            {home &&
              g.channel !== "credit" &&
              g.channel !== "bank" &&
              BigInt(
                g.channel === "cash"
                  ? home.credit_cash_minor
                  : home.credit_debit_minor,
              ) > 0n && (
                <div className="due-line">
                  <span>{tr("hpCreditFunding")}</span>
                  <b>
                    {M(
                      g.channel === "cash"
                        ? home.credit_cash_minor
                        : home.credit_debit_minor,
                    )}
                  </b>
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
    </section>
  );
}
