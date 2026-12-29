import { useState } from "react";
import { ErrorMessage } from "../../components/ui/State";
import { useCommand } from "../../hooks/useRows";
import { IncomeSheet, type IncomeAction } from "./IncomeSheet";
import { Disclosure } from "../../components/ui/Disclosure";
import { ItemNotes } from "../../components/ui/ItemNotes";
import {
  sortByRecorded,
  sortNewestFirst,
} from "../../lib/financial/recorded-order";
import { Icon } from "../../components/ui/Icon";
import { t as tr, formatDate, formatMonth, formatNumber } from "../../lib/i18n";
import type { BudgetItem, SalarySnapshot, SmartIntent, PaidRow } from "./model";
import { displayMoney as M } from "./model";
import { PaymentList } from "./RecordActions";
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
  const [sheet, setSheet] = useState<IncomeAction | null>(null);
  const command = useCommand("salary_command", onDone);
  const items = data.items.filter((i) => i.kind === "income"),
    b = data.income_breakdown;
  const paid = data.payments.filter((p) => p.income === true);
  const received = items.reduce((n, i) => n + BigInt(i.paid_minor), 0n);
  const pending = items.reduce((n, i) => n + BigInt(i.remaining_minor), 0n);
  const removed = items.filter((i) => i.cancelled);
  const active = items
    .filter((i) => !i.cancelled)
    .sort((x, y) => x.due_date.localeCompare(y.due_date));
  const receiptsOf = (item: BudgetItem) =>
    sortNewestFirst(
      paid.filter((p) => !p.reversed && p.series_id === item.series_id),
      (p) => p.payment_date ?? p.created_at,
    );
  const run = (action: string, item: BudgetItem) =>
    void command.run(action, {
      series_id: item.series_id,
      month: month + "-01",
    });
  // A removal from this month onward also cancels its first month; bring both back.
  const restoreAll = async (item: BudgetItem) => {
    const series_id = item.series_id,
      now = month + "-01";
    const steps: [string, string][] = [
      ["item_undo_stop", now],
      ...[...new Set([item.stopped_from!.slice(0, 10), now])].map(
        (m): [string, string] => ["item_restore_occurrence", m],
      ),
    ];
    for (const [action, m] of steps)
      if (!(await command.run(action, { series_id, month: m }))) return;
  };
  const restoredMonths = (item: BudgetItem) =>
    (data.income_history ?? []).flatMap((h) =>
      h.history_type === "override" &&
      h.series_id === item.series_id &&
      h.patch?.allow_stopped_occurrence &&
      h.month &&
      h.month.slice(0, 7) > month
        ? [h.month]
        : [],
    );
  const canKeepRest = data.income_receipt_version === 16;
  // What one receipt could cover: the plan less the month's other receipts.
  const expectedOf = (item: BudgetItem, receipt: PaidRow) =>
    receiptsOf(item).reduce(
      (n, p) => (p.id === receipt.id ? n : n - BigInt(p.amount_minor)),
      BigInt(item.planned_minor ?? item.amount_minor),
    );
  const receiptLines = (item: BudgetItem) => {
    const receipts = receiptsOf(item);
    return (
      <>
        {receipts.map((r) => (
          <div className="income-receipt" key={r.id}>
            <span>
              {tr("incReceivedLine", {
                amount: M(r.amount_minor),
                date: formatDate(r.payment_date ?? r.created_at),
              })}
            </span>
            <div className="row-actions">
              <button
                className="quiet"
                disabled={command.busy}
                onClick={() =>
                  data.planner_version === 12
                    ? setSheet({
                        mode: "receipt",
                        item,
                        receipt: r,
                        expected: expectedOf(item, r),
                      })
                    : onAdd({ type: "payment_edit", payment: r })
                }
              >
                {tr("incChangeAmount")}
              </button>
              <button
                className="quiet"
                disabled={command.busy}
                onClick={() => {
                  if (
                    window.confirm(
                      tr("incUndoConfirm", { amount: M(r.amount_minor) }),
                    )
                  )
                    void command.run("reverse_payment", { id: r.id });
                }}
              >
                {tr("incUndo")}
              </button>
            </div>
            <ItemNotes entity="payment" id={r.id} />
          </div>
        ))}
        {!receipts.length && BigInt(item.paid_minor) > 0n && (
          <p>
            {tr("incOldReceipt", { amount: M(item.paid_minor) })}
          </p>
        )}
      </>
    );
  };
  return (
    <>
      <div className="section-intro">
        <div>
          <h1>{tr("m137")}</h1>
        </div>
        <button onClick={() => setSheet({ mode: "add" })}>{tr("m267")}</button>
      </div>
      {!!active.length && (
        <section className="panel income-total">
          <span>{tr("incTotal")}</span>
          <strong>{M(data.effective_income_minor)}</strong>
          <small>
            {tr("incTotalLine", { received: M(received), pending: M(pending) })}
          </small>
        </section>
      )}
      {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
      <section aria-label={tr("m280")}>
        {active.map((item) => {
          const receipts = receiptsOf(item);
          const planned = BigInt(item.planned_minor ?? item.amount_minor);
          const got = BigInt(item.paid_minor);
          const missing = got > 0n && got < planned ? planned - got : 0n;
          const waiting = BigInt(item.remaining_minor) > 0n && !item.closed;
          return (
            <article
              className="budget-tile income-tile"
              key={item.series_id}
              aria-label={item.title}
            >
              <div className="item-emoji">
                <Icon name={item.emoji} />
              </div>
              <div className="grow">
                <div className="section-head">
                  <h2>{item.title}</h2>
                  <strong>
                    {M(waiting ? item.amount_minor : item.paid_minor)}
                  </strong>
                </div>
                <p className="tile-meta">
                  <span className="badge">
                    {waiting
                      ? got > 0n
                        ? tr("incPartly")
                        : tr("incWaiting")
                      : BigInt(item.remaining_minor) > 0n
                        ? tr("m283")
                        : tr("incReceived")}
                  </span>
                  {formatDate(item.due_date)} ·{" "}
                  {item.recurring ? tr("incMonthly") : tr("m197")}
                </p>
                {missing > 0n && (
                  <p className="income-rest">
                    {waiting ? (
                      <strong>
                        {tr("incLeft", { amount: M(item.remaining_minor) })}
                      </strong>
                    ) : (
                      tr("incNotCounted", {
                        amount: M(missing),
                        planned: M(planned),
                      })
                    )}
                  </p>
                )}
                {receiptLines(item)}
                <ItemNotes entity="salary_rule" id={item.series_id} />
                {item.stopped_from && (
                  <p>
                    {tr("incStops", { month: formatMonth(item.stopped_from) })}{" "}
                    <button
                      className="quiet"
                      disabled={command.busy}
                      onClick={() => run("item_undo_stop", item)}
                    >
                      {tr("incKeep")}
                    </button>
                  </p>
                )}
                <div className="row-actions">
                  {waiting && (
                    <button
                      className="primary"
                      disabled={command.busy}
                      onClick={() =>
                        data.planner_version === 12
                          ? setSheet({ mode: "receive", item })
                          : onAdd({ type: "pay", item })
                      }
                    >
                      {got > 0n ? tr("incReceiveRest") : tr("incReceive")}
                    </button>
                  )}
                  <button
                    disabled={command.busy}
                    onClick={() => setSheet({ mode: "edit", item })}
                  >
                    {tr("m303")}
                  </button>
                  <button
                    className="quiet danger"
                    disabled={command.busy}
                    onClick={() =>
                      setSheet({
                        mode: "remove",
                        item,
                        receipts,
                        restoredMonths: restoredMonths(item),
                      })
                    }
                  >
                    {tr("incRemove")}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
        {!active.length && (
          <div className="panel">
            <p>{tr("incEmpty")}</p>
            {!items.some((i) => i.income_type === "salary") && (
              <button onClick={() => onAdd({ type: "salary" })}>
                {tr("m285")}
              </button>
            )}
          </div>
        )}
      </section>
      {!!removed.length && (
        <Disclosure
          className="panel"
          label={tr("incRemoved", { count: formatNumber(removed.length) })}
        >
          {removed.map((item) => {
            const stopped =
              !!item.stopped_from && item.stopped_from.slice(0, 7) <= month;
            return (
              <div className="income-removed" key={item.series_id}>
                <div className="due-line">
                  <span>{item.title}</span>
                  <b>{M(item.planned_minor ?? item.amount_minor)}</b>
                </div>
                {receiptLines(item)}
                <div className="row-actions">
                  <button
                    disabled={command.busy}
                    onClick={() => run("item_restore_occurrence", item)}
                  >
                    {stopped ? tr("incRestoreMonth") : tr("incRestore")}
                  </button>
                  {stopped && (
                    <button
                      disabled={command.busy}
                      onClick={() => void restoreAll(item)}
                    >
                      {tr("incRestoreAll")}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </Disclosure>
      )}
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
      {sheet && (
        <IncomeSheet
          action={sheet}
          canKeepRest={canKeepRest}
          month={month}
          onDone={onDone}
          onClose={() => setSheet(null)}
        />
      )}
    </>
  );
}
