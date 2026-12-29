import { Disclosure } from "../../components/ui/Disclosure";
import { ItemNotes } from "../../components/ui/ItemNotes";
import { Icon } from "../../components/ui/Icon";
import { t as tr, formatDate, formatRecordedTime } from "../../lib/i18n";
import { sortNewestFirst } from "../../lib/financial/recorded-order";
import { useState } from "react";
import { useCommand } from "../../hooks/useRows";
import { supabase } from "../../lib/supabase/client";
import { ErrorMessage } from "../../components/ui/State";
import type { BudgetItem, SmartIntent, PaidRow } from "./model";
import { displayMoney as M, methodName } from "./model";
export function ManagementActions({
  onEdit,
  onDelete,
  onCancel,
  onStop,
  busy = false,
  cancelLabel = tr("m301"),
  stopLabel = tr("m302"),
}: {
  onEdit: () => void;
  onDelete: () => void;
  onCancel: () => void;
  onStop?: () => void;
  busy?: boolean;
  cancelLabel?: string;
  stopLabel?: string;
}) {
  return (
    <div className="row-actions">
      <button className="quiet" disabled={busy} onClick={onEdit}>
        {tr("m303")}
      </button>
      <Disclosure label={tr("uxItemActions")}>
        <button className="quiet danger" disabled={busy} onClick={onDelete}>
          {tr("m304")}
        </button>
        <button className="quiet danger" disabled={busy} onClick={onCancel}>
          {cancelLabel}
        </button>
        {onStop && (
          <button className="quiet danger" disabled={busy} onClick={onStop}>
            {stopLabel}
          </button>
        )}
      </Disclosure>
    </div>
  );
}
export function RecordActions({
  item,
  month,
  onAdd,
  onDone,
}: {
  item: BudgetItem;
  month: string;
  onAdd: (i: SmartIntent) => void;
  onDone: () => Promise<void>;
}) {
  const command = useCommand("salary_command", onDone);
  const act = (action: string, text: string) => {
    if (window.confirm(text))
      void command.run(action, {
        series_id: item.series_id,
        month: month + "-01",
      });
  };
  return (
    <>
      <ManagementActions
        busy={command.busy}
        onEdit={() => onAdd({ type: "item_edit", item })}
        onDelete={() => act("item_remove", tr("m305"))}
        onCancel={() =>
          act("item_cancel_occurrence", tr("m306") + month + tr("m307"))
        }
        cancelLabel={tr("m308")}
        onStop={
          item.recurring
            ? () => act("item_stop", tr("m309") + month + tr("m310"))
            : undefined
        }
        stopLabel={tr("m311")}
      />
      {item.cancelled && (
        <button
          disabled={command.busy}
          onClick={() => act("item_restore_occurrence", tr("m312"))}
        >
          {tr("m313")}
        </button>
      )}
      {item.stopped_from && (
        <button
          disabled={command.busy}
          onClick={() => act("item_undo_stop", tr("m314"))}
        >
          {tr("m315")}
        </button>
      )}
      {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
    </>
  );
}
export function PaymentList({
  payments,
  onAdd,
  onReverse,
}: {
  payments: PaidRow[];
  onAdd: (i: SmartIntent) => void;
  onReverse: (p: PaidRow) => void;
}) {
  const [error, setError] = useState("");
  // The financial date shown on the row decides the order, newest first.
  const dateOf = (p: PaidRow) => p.payment_date ?? p.created_at;
  const sorted = sortNewestFirst(payments, dateOf);
  async function edit(p: PaidRow) {
    if (!p.card_event_id) return onAdd({ type: "payment_edit", payment: p });
    const r = await supabase!
      .from("credit_events")
      .select("*")
      .eq("id", p.card_event_id)
      .single();
    if (r.error) setError(tr("m316"));
    else
      onAdd({
        type: p.source === "credit" ? "credit_repay" : "credit_correct",
        event: r.data,
      });
  }
  return (
    <>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {!payments.some((p) => !p.reversed) && <p>{tr("m317")}</p>}
      {sorted
        .filter((p) => !p.reversed)
        .map((p) => (
          <div className="paid-line" key={p.source + p.id}>
            <span className="paid-check">
              <Icon name="check" size={18} />
            </span>
            <div className="grow">
              <strong>{p.title}</strong>
              <p>{M(p.amount_minor)}</p>
              {dateOf(p) && (
                <small>
                  {tr("opDate")}: {formatDate(dateOf(p))}
                </small>
              )}
              {p.created_at && (
                <small className="recorded-time">
                  {tr("paRecorded")}: {formatRecordedTime(p.created_at)}
                </small>
              )}
              <ItemNotes
                entity={
                  p.card_event_id || p.source === "credit"
                    ? "credit_event"
                    : p.source === "legacy"
                      ? "transaction"
                      : "payment"
                }
                id={
                  p.card_event_id ??
                  (p.source === "legacy" ? p.transaction_id! : p.id)
                }
              />
              {!p.card_event_id && p.payment_channel && (
                <small>{methodName("cash", p.payment_channel)}</small>
              )}
            </div>
            <ManagementActions
              onEdit={() => void edit(p)}
              onDelete={() => onReverse(p)}
              onCancel={() => onReverse(p)}
              cancelLabel={tr("m318")}
            />
            <small>{tr("m319")}</small>
          </div>
        ))}
      {payments.some((p) => p.reversed) && (
        <details>
          <summary>{tr("m320")}</summary>
          {sorted
            .filter((p) => p.reversed)
            .map((p) => (
              <p key={p.id}>
                {p.title} · {M(p.amount_minor)} {tr("m321")}
                {dateOf(p) && (
                  <small>
                    {" "}
                    · {tr("opDate")}: {formatDate(dateOf(p))}
                  </small>
                )}
                {p.created_at && (
                  <small className="recorded-time">
                    {" "}
                    · {tr("paRecorded")}: {formatRecordedTime(p.created_at)}
                  </small>
                )}
              </p>
            ))}
        </details>
      )}
    </>
  );
}
