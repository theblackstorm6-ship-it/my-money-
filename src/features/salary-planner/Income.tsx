import { UnpaidFirstList } from "../../components/ui/UnpaidFirstList";
import { Disclosure } from "../../components/ui/Disclosure";
import { ItemNotes } from "../../components/ui/ItemNotes";
import { sortByRecorded } from "../../lib/financial/recorded-order";
import { Icon } from "../../components/ui/Icon";
import { t as tr, formatDate, formatNumber } from "../../lib/i18n";
import type { SalarySnapshot, SmartIntent, PaidRow } from "./model";
import { displayMoney as M } from "./model";
import { RecordActions, PaymentList } from "./RecordActions";
const sourceName = (s: string) =>
  s === "legacy_plan"
    ? tr("m263")
    : s === "legacy_receivable"
      ? tr("m264")
      : tr("m265");
export function Income({
  data,
  month,
  onAdd,
  onDone,
  onReverse,
}: {
  data: SalarySnapshot;
  month: string;
  onAdd: (i: SmartIntent) => void;
  onDone: () => Promise<void>;
  onReverse: (p: PaidRow) => void;
}) {
  const items = data.items.filter((i) => i.kind === "income"),
    b = data.income_breakdown;
  const paid = data.payments.filter((p) => p.income === true);
  return (
    <>
      <div className="section-intro">
        <div>
          <h1>{tr("m137")}</h1>
        </div>
        <button
          onClick={() =>
            onAdd({
              type: items.some((i) => i.income_type === "salary")
                ? "income"
                : "salary",
            })
          }
        >
          {tr("m267")}
        </button>
      </div>
      <section className="panel">
        <h2>{tr("m280")}</h2>
        {
          <UnpaidFirstList
            items={items}
            remaining={(i) => i.remaining_minor}
            date={(i) => i.due_date}
            id={(i) => i.series_id}
            inactive={(i) =>
              !!i.cancelled || (!!i.closed && BigInt(i.remaining_minor) > 0n)
            }
            renderItem={(item) => (
              <article className="budget-tile" key={item.series_id}>
                <div className="item-emoji">
                  <Icon name={item.emoji} />
                </div>
                <div className="grow">
                  <h3>{item.title}</h3>
                  <strong>
                    {M(
                      BigInt(item.remaining_minor) > 0n
                        ? item.remaining_minor
                        : item.amount_minor,
                    )}
                  </strong>
                  <ItemNotes entity="salary_rule" id={item.series_id} />
                  <p>
                    {formatDate(item.due_date)} ·{" "}
                    {item.recurring ? tr("m281") : tr("m197")}
                    {item.legacy_plan_id ? tr("m282") : ""}
                  </p>
                  {BigInt(item.remaining_minor) > 0n && !item.cancelled ? (
                    <button
                      className="primary small-button"
                      onClick={() => onAdd({ type: "pay", item })}
                    >
                      {tr("m202")}
                    </button>
                  ) : (
                    <span className="badge">
                      {item.cancelled ? tr("m283") : tr("m284")}
                    </span>
                  )}
                  <RecordActions
                    item={item}
                    month={month}
                    onAdd={onAdd}
                    onDone={onDone}
                  />
                </div>
              </article>
            )}
          />
        }
        {!items.length && (
          <button onClick={() => onAdd({ type: "salary" })}>
            {tr("m285")}
          </button>
        )}
      </section>
      <Disclosure className="panel" label={tr("m268")}>
        <section className="income-breakdown">
          <h2>{tr("m268")}</h2>
          {b ? (
            <>
              <dl>
                {[
                  [tr("m269"), b.base_minor],
                  [tr("m270"), b.adjustments_minor],
                  [tr("m271"), b.bonuses_minor],
                  [tr("m272"), b.additional_minor],
                  [tr("m273"), b.collections_minor],
                ].map(([label, amount]) => (
                  <div className="due-line" key={label}>
                    <dt>{label}</dt>
                    <dd>{M(amount)}</dd>
                  </div>
                ))}
              </dl>
              <div className="due-line">
                <strong>
                  {tr("m274")} {month}
                </strong>
                <strong>{M(b.total_minor)}</strong>
              </div>
              <div className="due-line">
                <span>{tr("m136")}</span>
                <strong>{M(b.effective_total_minor)}</strong>
              </div>
              <h3>{tr("m275")}</h3>
              {b.components.map((c, i) => (
                <div className="income-source" key={c.series_id ?? i}>
                  <strong>
                    {c.title} · {M(c.expected_minor)}
                  </strong>
                  {c.series_id && (
                    <ItemNotes
                      entity="salary_rule"
                      id={c.series_id}
                      month={c.month.slice(0, 7)}
                    />
                  )}
                  <p>
                    {sourceName(c.source)} · {c.month.slice(0, 7)} ·{" "}
                    {c.recurring ? tr("m196") : tr("m276")}
                  </p>
                  <p>
                    {tr("m277")} {M(c.confirmed_minor)}
                  </p>
                </div>
              ))}
              {!b.components.length && <p>{tr("m278")}</p>}
            </>
          ) : (
            <p>{tr("m279")}</p>
          )}
        </section>
      </Disclosure>
      <Disclosure className="panel" label={tr("uxIncomeDetails")}>
        <section className="panel">
          <h2>{tr("m286")}</h2>
          <p>{tr("m287")}</p>
          <PaymentList payments={paid} onAdd={onAdd} onReverse={onReverse} />
        </section>
        <section className="panel">
          <h2>{tr("m288")}</h2>
          <p>{tr("m289")}</p>
          {data.income_history?.length ? (
            <details>
              <summary>
                {tr("m290")}
                {formatNumber(data.income_history.length)})
              </summary>
              {sortByRecorded(data.income_history).map((h, i) => (
                <div className="due-line" key={h.id ?? i}>
                  <div>
                    <strong>{h.title}</strong>
                    <ItemNotes
                      entity="salary_rule"
                      id={h.series_id}
                      month={(h.month ?? h.effective_from).slice(0, 7)}
                      editable={false}
                    />
                    <small>
                      {h.effective_from?.slice(0, 7)}
                      {h.effective_to
                        ? " ← " + h.effective_to.slice(0, 7)
                        : ""}{" "}
                      ·{" "}
                      {h.history_type === "change_event"
                        ? h.action === "item_cancel"
                          ? tr("m291")
                          : h.action === "item_delete"
                            ? tr("m292")
                            : tr("m293")
                        : h.history_type === "override"
                          ? tr("m294")
                          : tr("m295")}
                      {h.archived ? tr("m296") : ""}
                    </small>
                    {h.created_at && (
                      <small>
                        {tr("opDate")}: {formatDate(h.created_at)}
                      </small>
                    )}
                  </div>
                  <b>{M(h.amount_minor ?? h.patch?.amount_minor)}</b>
                </div>
              ))}
            </details>
          ) : (
            <p>{tr("m297")}</p>
          )}
        </section>
      </Disclosure>
    </>
  );
}
