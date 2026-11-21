import { reviewSummary } from "../../lib/financial/monthly-review";
import { t, formatDate } from "../../lib/i18n";
import { displayMoney as M, type SalarySnapshot } from "./model";
export function MonthlyReview({ data }: { data: SalarySnapshot }) {
  const b = data.income_breakdown;
  const { commitments, paid, received: incomePaid } = reviewSummary(data);
  const due = [
    ...data.items
      .filter(
        (i) =>
          i.method === "cash" &&
          !i.closed &&
          !i.cancelled &&
          BigInt(i.remaining_minor) > 0n,
      )
      .map((i) => ({
        id: i.series_id,
        title: i.title,
        date: i.due_date,
        amount: i.remaining_minor,
      })),
    ...data.credit_dues
      .filter((i) => BigInt(i.remaining_minor) > 0n)
      .map((i, n) => ({
        id: i.id ?? `card-${n}`,
        title: i.title,
        date: i.due_date,
        amount: i.remaining_minor,
      })),
    ...(data.legacy_schedules ?? [])
      .filter((i) => i.direction === "pay" && BigInt(i.remaining_minor) > 0n)
      .map((i) => ({
        id: i.id,
        title: i.title,
        date: i.due_date,
        amount: i.remaining_minor,
      })),
  ]
    .filter((i) => i.date?.slice(0, 7) === data.month.slice(0, 7))
    .sort((a, b) => a.date.localeCompare(b.date));
  const rows = [
    [
      t("reviewSalary"),
      b ? BigInt(b.base_minor) + BigInt(b.adjustments_minor) : null,
    ],
    [
      t("reviewOtherIncome"),
      b
        ? BigInt(b.bonuses_minor) +
          BigInt(b.additional_minor) +
          BigInt(b.collections_minor)
        : null,
    ],
    [t("reviewExpected"), data.estimated_income_minor],
    [t("reviewEffective"), data.effective_income_minor],
    [t("reviewObligations"), commitments],
    [t("reviewCash"), data.allocation?.cash_planned_minor ?? null],
    [t("reviewDebit"), data.allocation?.debit_planned_minor ?? null],
    [t("reviewCredit"), data.card_commitment_minor],
    [t("reviewRemaining"), data.remaining_minor],
  ] as const;
  return (
    <section className="panel monthly-review" aria-label={t("monthlyReview")}>
      <h2>{t("monthlyReview")}</h2>
      <p className="small muted">{t("reviewPlanNote")}</p>
      <dl>
        {rows.map(([label, amount]) => (
          <div className="due-line" key={label}>
            <dt>{label}</dt>
            <dd>{M(amount)}</dd>
          </div>
        ))}
      </dl>
      <div className="review-recorded">
        <p>
          {t("reviewPaid")}: <strong>{M(paid)}</strong>
        </p>
        <p>
          {t("reviewIncomeOnly")}: <strong>{M(incomePaid)}</strong>
        </p>
      </div>
      <details>
        <summary>
          {t("reviewUpcoming")} ({due.length})
        </summary>
        {!due.length ? (
          <p>{t("reviewNoDates")}</p>
        ) : (
          due.map((i) => (
            <div className="due-line" key={i.id}>
              <div className="grow">
                <strong>{i.title}</strong>
                <p className="small muted">{formatDate(i.date)}</p>
              </div>
              <b>{M(i.amount)}</b>
            </div>
          ))
        )}
      </details>
    </section>
  );
}
