import { useEffect, useRef, useState } from "react";
import { Disclosure } from "../../components/ui/Disclosure";
import { FinancialIconPicker } from "../../components/ui/FinancialIconPicker";
import { Icon } from "../../components/ui/Icon";
import { NotesField, useNotes } from "../../components/ui/ItemNotes";
import { useCommand } from "../../hooks/useRows";
import { parseMoney } from "../../lib/financial/money";
import { iconId } from "../../lib/financial/icons";
import { t as tr, formatMonth } from "../../lib/i18n";
import { displayMoney as M, type BudgetItem, type PaidRow } from "./model";

export type IncomeAction =
  | { mode: "add" }
  | { mode: "edit"; item: BudgetItem }
  | { mode: "receive"; item: BudgetItem }
  | { mode: "receipt"; item: BudgetItem; receipt: PaidRow; expected: bigint }
  | {
      mode: "remove";
      item: BudgetItem;
      receipts: PaidRow[];
      /** Later months that were brought back one by one, so a stop alone would skip them. */
      restoredMonths: string[];
    };

const toInput = (minor: string | number) => {
  const v = BigInt(minor);
  return v % 100n === 0n
    ? String(v / 100n)
    : `${v / 100n}.${String(v % 100n).padStart(2, "0")}`;
};
const plannedOf = (i: BudgetItem) => i.planned_minor ?? i.amount_minor;

/** One small form per action. Every write goes through the existing salary_command RPC. */
export function IncomeSheet({
  action,
  canKeepRest,
  month,
  onDone,
  onClose,
}: {
  action: IncomeAction;
  canKeepRest: boolean;
  month: string;
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const notes = useNotes();
  const item = action.mode === "add" ? undefined : action.item;
  const [emoji, setEmoji] = useState(
    item?.emoji ?? iconId("circle-dollar-sign"),
  );
  const [error, setError] = useState("");
  const [typed, setTyped] = useState<bigint | null>(() =>
    action.mode === "receipt" ? BigInt(action.receipt.amount_minor) : null,
  );
  // How much of the expected amount the typed receipt leaves uncovered.
  const expected =
    action.mode === "receive"
      ? BigInt(action.item.remaining_minor)
      : action.mode === "receipt"
        ? action.expected
        : 0n;
  const rest =
    canKeepRest && typed !== null && typed > 0n && typed < expected
      ? expected - typed
      : 0n;
  const [saving, setSaving] = useState(false);
  // Removing can take two writes, so refreshing and closing wait for the last one.
  const command = useCommand("salary_command", async () => {});
  const busy = saving || command.busy;
  // Receipts already reversed by a removal that stopped halfway; a retry skips them.
  const reversed = useRef(new Set<string>());
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    const text = (name: string) => String(f.get(name) ?? "").trim();
    const steps: [string, Record<string, unknown>][] = [];
    const settle =
      rest > 0n ? { keep_remaining: text("rest") !== "none" } : {};
    const at = { month: month + "-01" };
    setError("");
    try {
      if (action.mode === "remove") {
        // Money already recorded on this month is reversed first, never dropped.
        for (const r of action.receipts.filter(
          (r) => !reversed.current.has(r.id),
        ))
          steps.push(["reverse_payment", { id: r.id }]);
        const { series_id } = action.item;
        const forward = text("scope") === "forward";
        if (forward) steps.push(["item_stop", { series_id, ...at }]);
        for (const m of [at.month, ...(forward ? action.restoredMonths : [])])
          steps.push(["item_cancel_occurrence", { series_id, month: m }]);
      } else if (action.mode === "receive")
        steps.push([
          "pay",
          {
            series_id: action.item.series_id,
            ...at,
            amount_minor: parseMoney(text("amount")),
            planner: true,
            payment_channel:
              action.item.payment_channel === "cash" ? "cash" : "debit",
            ...settle,
          },
        ]);
      else if (action.mode === "receipt") {
        const r = action.receipt;
        const note = notes.get({ entity: "payment", id: r.id });
        steps.push([
          "payment_edit",
          {
            id: r.id,
            source: r.source,
            transaction_id: r.transaction_id,
            amount_minor: parseMoney(text("amount")),
            planner: true,
            payment_channel: r.payment_channel === "cash" ? "cash" : "debit",
            ...(r.payment_date ? { date: r.payment_date } : {}),
            ...(note ? { notes: note } : {}),
            ...settle,
          },
        ]);
      } else {
        const repeat = item?.recurring || f.get("recurring") === "on";
        const data = {
          ...at,
          title: text("title"),
          amount_minor: parseMoney(text("amount")),
          due_day: Number(text("due_day")),
          emoji,
          recurring: repeat,
          ...(notes.ready ? { notes: String(f.get("notes") ?? "") } : {}),
        };
        steps.push(
          item
            ? [
                "item_edit",
                {
                  ...data,
                  series_id: item.series_id,
                  // Turning on repetition only means something from this month onward.
                  scope: item.recurring
                    ? text("scope")
                    : repeat
                      ? "forward"
                      : "month",
                },
              ]
            : [
                "item_create",
                {
                  ...data,
                  kind: "income",
                  income_type: "additional",
                  essential: true,
                  method: "cash",
                  card_id: null,
                  periods: 1,
                },
              ],
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("m340"));
      return;
    }
    setSaving(true);
    let done = 0;
    for (const [name, data] of steps) {
      if (!(await command.run(name, data))) break;
      if (name === "reverse_payment") reversed.current.add(String(data.id));
      done++;
    }
    try {
      if (done) await onDone();
    } finally {
      setSaving(false);
    }
    // Stay open on a failure so its message is seen and the rest can be retried.
    if (done === steps.length) onClose();
  }

  const amount = (label: string, value: string | number | undefined) => (
    <label>
      {label} {tr("m368")}
      <input
        name="amount"
        inputMode="decimal"
        dir="ltr"
        autoComplete="off"
        defaultValue={value === undefined ? "" : toInput(value)}
        onChange={(e) => {
          try {
            setTyped(BigInt(parseMoney(e.target.value)));
          } catch {
            setTyped(null);
          }
        }}
        required
      />
    </label>
  );
  const scope = (forward: string, only: string) => (
    <fieldset className="recurring-scope-options">
      <legend>{tr("incWhich")}</legend>
      {(
        [
          ["month", only],
          ["forward", forward],
        ] as const
      ).map(([value, label]) => (
        <label className="recurring-scope-option" key={value}>
          <input
            type="radio"
            name="scope"
            value={value}
            defaultChecked={value === "month"}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
  const restChoice = rest > 0n && (
    <fieldset className="recurring-scope-options">
      <legend>{tr("incRest", { amount: M(rest) })}</legend>
      {(
        [
          ["expected", tr("incRestExpected")],
          ["none", tr("incRestNone")],
        ] as const
      ).map(([value, label]) => (
        <label className="recurring-scope-option" key={value}>
          <input
            type="radio"
            name="rest"
            value={value}
            defaultChecked={value === "expected"}
          />
          <span>{label}</span>
        </label>
      ))}
    </fieldset>
  );
  const named = { name: item?.title ?? "" };
  const inMonth = { month: formatMonth(month) };
  const heading = {
    add: () => tr("incAddTitle"),
    edit: () => tr("incEditTitle", named),
    receive: () => tr("incReceiveTitle", named),
    receipt: () => tr("incReceiptTitle", named),
    remove: () => tr("incRemoveTitle", named),
  }[action.mode]();

  return (
    <dialog
      ref={dialog}
      className="smart-dialog"
      aria-labelledby="income-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current && !busy) onClose();
      }}
    >
      <div className="sheet-handle" />
      <div className="section-head">
        <h2 id="income-heading">{heading}</h2>
        <button
          type="button"
          className="quiet"
          aria-label={tr("m351")}
          disabled={busy}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      <form onSubmit={(e) => void submit(e)}>
        <fieldset className="smart-fields" disabled={busy}>
          {action.mode === "receive" && (
            <>
              {amount(tr("incReceivedAmount"), action.item.remaining_minor)}
              {restChoice}
              {!canKeepRest && (
                <p className="muted small">{tr("incReceiveHint")}</p>
              )}
            </>
          )}
          {action.mode === "receipt" && (
            <>
              {amount(tr("incReceivedAmount"), action.receipt.amount_minor)}
              {restChoice}
            </>
          )}
          {(action.mode === "add" || action.mode === "edit") && (
            <>
              <label>
                {tr("incName")}
                <input
                  name="title"
                  required
                  maxLength={120}
                  autoComplete="off"
                  defaultValue={item?.title}
                />
              </label>
              {amount(tr("m052"), item && plannedOf(item))}
              <label>
                {tr("incDay")}
                <input
                  name="due_day"
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="31"
                  required
                  defaultValue={item?.due_day ?? 1}
                />
              </label>
              {item?.recurring ? (
                scope(tr("incForward", inMonth), tr("incOnly", inMonth))
              ) : (
                <label className="check-label">
                  <input name="recurring" type="checkbox" />
                  {tr("m379")}
                </label>
              )}
              <Disclosure label={tr("uxOptions")}>
                <FinancialIconPicker value={emoji} onChange={setEmoji} />
                <NotesField
                  target={
                    item && { entity: "salary_rule", id: item.series_id }
                  }
                />
              </Disclosure>
            </>
          )}
          {action.mode === "remove" && (
            <>
              {action.item.recurring ? (
                scope(tr("incForward", inMonth), tr("incOnly", inMonth))
              ) : (
                <p>{tr("incRemoveOnce", inMonth)}</p>
              )}
              {!!action.receipts.length && (
                <p className="notice">
                  {tr("incRemoveReceipts", {
                    amount: M(
                      action.receipts.reduce(
                        (n, r) => n + BigInt(r.amount_minor),
                        0n,
                      ),
                    ),
                  })}
                </p>
              )}
              <p className="muted small">{tr("incRemoveHint")}</p>
            </>
          )}
          {(error || command.error) && (
            <p role="alert" className="error">
              {error || command.error}
            </p>
          )}
          <button
            className={action.mode === "remove" ? "danger" : "primary"}
            disabled={busy || !navigator.onLine}
          >
            {busy
              ? tr("m418")
              : action.mode === "remove"
                ? tr("incRemove")
                : action.mode === "receive"
                  ? tr("incReceive")
                  : tr("incSave")}
          </button>
        </fieldset>
      </form>
    </dialog>
  );
}
