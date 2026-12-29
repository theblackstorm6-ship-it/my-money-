import { MonthlyReview } from "../salary-planner/MonthlyReview";
import { ItemNotes, useNotes } from "../../components/ui/ItemNotes";
import { Allocation } from "../salary-planner/Allocation";
import { Disclosure } from "../../components/ui/Disclosure";
import {
  completedCommitments,
  reviewSummary,
  upcomingCommitments,
} from "../../lib/financial/monthly-review";
import { t as tr, formatDate, formatNumber } from "../../lib/i18n";
import type { SalarySnapshot, SmartIntent } from "../salary-planner/model";
import { displayMoney as M } from "../salary-planner/model";
export function SalaryForecast({
  data,
  onAdd,
  onBudget,
  onIncome,
  onSettings,
}: {
  data: SalarySnapshot;
  onAdd: (intent: SmartIntent) => void;
  onBudget: (month?: string) => void;
  onIncome: () => void;
  onSettings: () => void;
}) {
  const { userId } = useNotes();
  const baseSalary = data.items.find(
    (i) => i.kind === "income" && i.income_type === "salary",
  );
  const summary = reviewSummary(data);
  const creditPaid =
    BigInt(data.card_commitment_minor) - BigInt(data.card_outstanding_minor);
  const upcoming = upcomingCommitments(data).slice(0, 3);
  const completed = completedCommitments(data);
  const fullyReceived =
    summary.received > 0n &&
    summary.received >= BigInt(data.effective_income_minor);
  return (
    <>
      <section className="home-methods" aria-label={tr("hpOverview")}>
        {(
          [
            ["hpRemaining", data.remaining_minor, "hpAfterCommitments"],
            ["hpCash", data.home_summary?.cash_minor, "hpMonthlyPlan"],
            ["hpDebit", data.home_summary?.debit_minor, "hpIncludesCredit"],
          ] as const
        ).map(([label, amount, hint]) => (
          <div
            className={
              label === "hpRemaining"
                ? "home-metric salary-hero home-primary"
                : "home-metric panel"
            }
            key={label}
          >
            <span>{tr(label)}</span>
            {label === "hpRemaining" ? (
              <h1
                className={
                  amount != null && BigInt(amount) < 0n ? "negative" : ""
                }
              >
                {M(amount)}
              </h1>
            ) : (
              <strong>{M(amount)}</strong>
            )}
            <small>{tr(hint)}</small>
          </div>
        ))}
      </section>
      {/* Unpaid dues lead, so a repayment visibly lowers them. Remaining still
          deducts the full dues: what was repaid has left the income too.
          Already inside Cash + Debit: a sub-line, never a fourth addend. */}
      {(data.profiles.length > 0 ||
        BigInt(data.card_commitment_minor) > 0n) && (
        <p className="home-credit-line" data-testid="home-credit-line">
          <span>{tr("hpCreditLine")}</span>
          <strong>{M(data.card_outstanding_minor)}</strong>
          {creditPaid > 0n && (
            <small>
              {tr("hpCreditPaid")} {M(creditPaid)} {tr("hpCreditOf")}{" "}
              {M(data.card_commitment_minor)}
            </small>
          )}
        </p>
      )}
      {!data.home_summary && <p className="notice">{tr("hpMigration")}</p>}
      <section className="panel home-facts">
        <div className="due-line">
          <div>
            <span>
              {tr(
                fullyReceived
                  ? "uxConfirmedIncome"
                  : data.effective_income_minor === data.estimated_income_minor
                    ? "uxHomeIncome"
                    : "uxIncomeUsed",
              )}
            </span>
            <strong>{M(data.effective_income_minor)}</strong>
            {!fullyReceived && (
              <small>
                {summary.received > 0n
                  ? `${tr("uxHomeConfirmed")}: ${M(summary.received)}`
                  : tr("uxUnconfirmedIncome")}
              </small>
            )}
          </div>
          <button className="quiet" onClick={onIncome}>
            {tr("m303")}
          </button>
        </div>
        <div className="due-line">
          <span>{tr("uxHomeCommitments")}</span>
          <strong>{M(summary.commitments)}</strong>
          <button className="quiet" onClick={() => onBudget()}>
            {tr("uxDetails")}
          </button>
        </div>
      </section>
      <section className="panel next-payment" aria-label={tr("uxNextPayment")}>
        <h2>{tr("uxNextPayment")}</h2>
        {upcoming.length ? (
          upcoming.map((next) => (
            <button
              key={`${next.id}:${next.date}`}
              className="notification-line"
              onClick={() => onBudget(next.date.slice(0, 7))}
            >
              <span>
                <strong>{next.title}</strong>
                <small>{formatDate(next.date)}</small>
              </span>
              <b>{M(next.amount)}</b>
            </button>
          ))
        ) : (
          <p>{tr("uxNoUpcoming")}</p>
        )}
      </section>
      <Disclosure
        className="completed-payments panel"
        label={`${tr("completedPayments")} (${formatNumber(completed.length)})`}
      >
        {completed.map((item) => (
          <button
            className="notification-line"
            key={item.id}
            onClick={() => onBudget()}
          >
            <span>
              <strong>{item.title}</strong>
              <small>
                {tr(item.paidOn ? "opPaid" : "paDue")}:{" "}
                {formatDate(item.paidOn ?? item.date)}
              </small>
            </span>
            <b>{M(item.amount)}</b>
          </button>
        ))}
      </Disclosure>
      {BigInt(data.unconfigured_card_minor) > 0n && (
        <p className="notice">
          {tr("m130")}
          <button onClick={onSettings}>{tr("m131")}</button>
        </p>
      )}
      <Disclosure label={tr("uxHomeDetails")} className="panel home-details">
        <MonthlyReview data={data} />
        <Allocation data={data} onAdd={onAdd} />
        <div className="due-line">
          <span>{tr("m127")}</span>
          <strong>{M(data.safe_minor)}</strong>
        </div>
        <button className="quiet" onClick={() => onAdd({ type: "buffer" })}>
          {tr("m128")} {M(data.buffer_minor)}
        </button>
        {userId && <ItemNotes entity="buffer" id={userId} />}
        <section className="income-note">
          <button
            onClick={() =>
              onAdd(
                baseSalary
                  ? { type: "item_edit", item: baseSalary }
                  : { type: "salary" },
              )
            }
          >
            {tr("m133")}
          </button>
        </section>
        <section className="overdue-panel">
          <h2>{tr("m145")}</h2>
          {data.overdue.map((d, i) => (
            <div className="due-line" key={i}>
              <span>
                {d.title}
                <small>{formatDate(d.due_date)}</small>
              </span>
              <b>{M(d.remaining_minor)}</b>
            </div>
          ))}
          {!data.overdue.length && <p>{tr("m148")}</p>}
        </section>
      </Disclosure>
    </>
  );
}
