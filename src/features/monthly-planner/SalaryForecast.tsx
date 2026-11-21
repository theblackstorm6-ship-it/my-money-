import { MonthlyReview } from "../salary-planner/MonthlyReview";
import { ItemNotes, useNotes } from "../../components/ui/ItemNotes";
import { Allocation } from "../salary-planner/Allocation";
import { Icon } from "../../components/ui/Icon";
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
  onBudget: () => void;
  onIncome: () => void;
  onSettings: () => void;
}) {
  const { userId } = useNotes();
  const baseSalary = data.items.find(
    (i) => i.kind === "income" && i.income_type === "salary",
  );
  const stats = [
    [tr("m120"), data.estimated_income_minor, "", "income"],
    [tr("m121"), data.essential_minor, "", "essential"],
    [tr("m122"), data.card_commitment_minor, "", "credit"],
    [tr("m123"), data.optional_minor, "", "optional"],
  ].filter(
    ([, , , color]) =>
      color !== "credit" ||
      data.profiles.length > 0 ||
      BigInt(data.card_commitment_minor) > 0n,
  );
  return (
    <>
      <section className="salary-hero">
        <div className="hero-top">
          <span>{tr("m124")}</span>
          <span className="hero-pill">{tr("m125")}</span>
        </div>
        <p>{tr("m126")}</p>
        <h1 className={BigInt(data.remaining_minor) < 0n ? "negative" : ""}>
          {M(data.remaining_minor)}
        </h1>
        <div className="hero-safe">
          <span>{tr("m127")}</span>
          <strong>{M(data.safe_minor)}</strong>
        </div>
        <button className="hero-link" onClick={() => onAdd({ type: "buffer" })}>
          {tr("m128")} {M(data.buffer_minor)} <span>{tr("m129")}</span>
        </button>
        {userId && <ItemNotes entity="buffer" id={userId} />}
      </section>
      <MonthlyReview data={data} />
      <Allocation data={data} onAdd={onAdd} />
      <div className="salary-stats">
        {stats.map(([title, amount, icon, color]) => (
          <article key={title} className={"salary-stat " + color}>
            <span className="stat-icon">
              <Icon
                name={
                  color === "credit"
                    ? "card"
                    : color === "income"
                      ? "income"
                      : color === "optional"
                        ? "wishlist"
                        : "budget"
                }
              />
            </span>
            <span>{title}</span>
            <strong>{M(amount)}</strong>
          </article>
        ))}
      </div>
      {BigInt(data.unconfigured_card_minor) > 0n && (
        <p className="notice">
          {tr("m130")}
          <button onClick={onSettings}>{tr("m131")}</button>
        </p>
      )}
      <section className="panel income-note">
        <div className="section-head">
          <h2>{tr("m132")}</h2>
          <button
            className="quiet"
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
        </div>
        <p className="muted">
          {tr("m134")} {M(data.estimated_income_minor)} {tr("m135")}
        </p>
        <div className="due-line">
          <span>{tr("m136")}</span>
          <strong>{M(data.effective_income_minor)}</strong>
        </div>
        <button className="primary" onClick={onIncome}>
          {tr("m137")}
        </button>
      </section>
      {(data.profiles.length > 0 || data.credit_dues.length > 0) && (
        <section className="panel">
          <div className="section-head">
            <h2>{tr("m138")}</h2>
            <button className="quiet" onClick={onBudget}>
              {tr("m139")}
            </button>
          </div>
          <p className="muted">
            {tr("m140")} {M(data.card_outstanding_minor)}
            {tr("m141")}
          </p>
          {data.credit_dues.slice(0, 4).map((d, i) => (
            <div className="due-line" key={d.id ?? i}>
              <span className="due-dot" />
              <div>
                <strong>{d.title}</strong>
                <ItemNotes
                  entity={
                    d.series_id
                      ? "salary_rule"
                      : d.event_id
                        ? "credit_event"
                        : "schedule"
                  }
                  id={d.series_id ?? d.event_id ?? d.id!}
                  month={d.plan_month?.slice(0, 7)}
                />
                <small>
                  {formatDate(d.due_date)} ·{" "}
                  {d.source === "planned" ? tr("m142") : tr("m143")}
                </small>
              </div>
              <b>{M(d.gross_minor)}</b>
            </div>
          ))}
          {!data.credit_dues.length && <p className="muted">{tr("m144")}</p>}
        </section>
      )}
      <section className="panel overdue-panel">
        <div className="section-head">
          <h2>{tr("m145")}</h2>
          <span className="badge warm">{M(data.overdue_minor)}</span>
        </div>
        <p className="muted small">{tr("m146")}</p>
        {data.overdue.length ? (
          <details>
            <summary>
              {formatNumber(data.overdue.length)} {tr("m147")}
            </summary>
            {data.overdue.map((d, i) => (
              <div className="due-line" key={i}>
                <div>
                  <strong>{d.title}</strong>
                  <ItemNotes
                    entity={
                      d.series_id
                        ? "salary_rule"
                        : d.event_id
                          ? "credit_event"
                          : "schedule"
                    }
                    id={d.series_id ?? d.event_id ?? d.id!}
                    month={d.plan_month?.slice(0, 7)}
                  />
                  <small>{formatDate(d.due_date)}</small>
                </div>
                <b>{M(d.remaining_minor)}</b>
              </div>
            ))}
          </details>
        ) : (
          <p className="positive">{tr("m148")}</p>
        )}
      </section>
    </>
  );
}
