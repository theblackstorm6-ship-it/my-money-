import { Disclosure } from "../../components/ui/Disclosure";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase/client";
import { useCommand } from "../../hooks/useRows";
import { sortNewestFirst } from "../../lib/financial/recorded-order";
import { t as tr, formatDate } from "../../lib/i18n";
import { cairoDate } from "../../lib/financial/dates";
import { parseMoney } from "../../lib/financial/money";
import { creditError } from "../../lib/financial/creditErrors";
import { CalendarField } from "../../components/ui/CalendarField";
import { NotesField } from "../../components/ui/ItemNotes";
import { ErrorMessage } from "../../components/ui/State";
import {
  displayMoney as M,
  type SalarySnapshot,
  type SmartIntent,
} from "./model";
export type RepaymentTarget = {
  id: string;
  event_id: string;
  title: string;
  kind: string;
  due_date: string;
  purchase_date: string;
  original_minor: string;
  gross_minor: string;
  paid_minor: string;
  remaining_minor: string;
  sequence: number;
  periods: number;
};
export type RepaymentState = {
  profile: { balance_minor: string };
  targets: RepaymentTarget[];
  record_count: number;
  unallocated_minor: string;
  unallocated_payments: {
    id: string;
    event_date: string;
    remaining_minor: string;
  }[];
};
type Preview = {
  token: string;
  amount_minor: string;
  allocated_minor: string;
  unallocated_minor: string;
  debt_after_minor: string;
  existing_payment: boolean;
  allocations: {
    due_id: string;
    title: string;
    due_date: string;
    amount_minor: string;
    remaining_after_minor: string;
  }[];
};
export const moneyInput = (v: string) => {
  const n = BigInt(v);
  return `${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
};
export function PurchaseRepaymentForm({
  intent,
  data,
  onDone,
  onClose,
  onBusyChange,
}: {
  intent: SmartIntent;
  data: SalarySnapshot;
  onDone: () => Promise<void>;
  onClose: () => void;
  onBusyChange?: (v: boolean) => void;
}) {
  const [card, setCard] = useState(
    intent.accountId ?? data.profiles[0]?.card_id ?? "",
  );
  const [state, setState] = useState<RepaymentState | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<Record<string, string>>({}),
    [amount, setAmount] = useState(""),
    [channel, setChannel] = useState("debit"),
    [date, setDate] = useState(cairoDate()),
    [notes, setNotes] = useState(""),
    [paymentId, setPaymentId] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null),
    [previewing, setPreviewing] = useState(false);
  const command = useCommand("credit_repayment_command", async () => {
    try {
      await onDone();
    } finally {
      onClose();
    }
  });
  const busy = command.busy || previewing;
  useEffect(() => {
    onBusyChange?.(busy);
    return () => onBusyChange?.(false);
  }, [busy, onBusyChange]);
  useEffect(() => {
    let live = true;
    setState(null);
    setLoading(true);
    setError("");
    setPreview(null);
    setPaymentId("");
    void supabase!
      .rpc("credit_repayment_state", { p_card_id: card })
      .then((r) => {
        if (!live) return;
        setLoading(false);
        if (r.error) {
          setError(tr("ccLoadError"));
          return;
        }
        const next = r.data as RepaymentState;
        setState(next);
        const init: Record<string, string> = {};
        let available =
          BigInt(next.profile.balance_minor) < 0n
            ? -BigInt(next.profile.balance_minor)
            : 0n;
        // Already-recorded money is allocated, never recorded as another bank payment.
        if (
          next.unallocated_payments.length &&
          (intent.allocateExisting ||
            (available === 0n && intent.dueIds?.length))
        ) {
          const payment = next.unallocated_payments[0];
          setPaymentId(payment.id);
          available = BigInt(payment.remaining_minor);
        }
        for (const d of next.targets) {
          if (
            intent.dueIds?.includes(d.id) &&
            BigInt(d.remaining_minor) > 0n &&
            available > 0n
          ) {
            const part =
              BigInt(d.remaining_minor) < available
                ? BigInt(d.remaining_minor)
                : available;
            init[d.id] = moneyInput(part.toString());
            available -= part;
          }
        }
        // Partial repayment: keep the due selected but let the user type the amount.
        if (intent.partial && intent.dueIds?.length === 1) {
          const only = intent.dueIds[0];
          if (only in init) {
            setSelected({ [only]: "" });
            setAmount("");
            return;
          }
        }
        setSelected(init);
        setAmount(
          moneyInput(
            Object.values(init)
              .reduce((n, v) => n + BigInt(parseMoney(v)), 0n)
              .toString(),
          ),
        );
      });
    return () => {
      live = false;
    };
  }, [card, retry, intent.dueIds, intent.allocateExisting, intent.partial]);
  function changeSelection(id: string, value: string | null) {
    const next = { ...selected };
    if (value === null) delete next[id];
    else next[id] = value;
    setSelected(next);
    try {
      setAmount(
        moneyInput(
          Object.values(next)
            .reduce((n, v) => n + BigInt(parseMoney(v)), 0n)
            .toString(),
        ),
      );
    } catch {
      /* Validate incomplete numeric text before preview. */
    }
  }
  function payload() {
    return {
      card_id: card,
      amount_minor: parseMoney(amount).toString(),
      date,
      payment_channel: channel,
      notes,
      allocations: Object.entries(selected).map(([due_id, value]) => ({
        due_id,
        amount_minor: parseMoney(value).toString(),
      })),
      ...(paymentId ? { payment_id: paymentId } : {}),
    };
  }
  async function getPreview() {
    setError("");
    setPreviewing(true);
    try {
      const r = await supabase!.rpc("credit_repayment_preview", {
        p_data: payload(),
      });
      if (r.error)
        throw Error(
          creditError(r.error.message, r.error.code) ?? tr("ccInvalidError"),
        );
      setPreview(r.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : tr("ccInvalidError"));
    } finally {
      setPreviewing(false);
    }
  }
  return (
    <section className="purchase-repayment">
      <p className="small muted">{tr("uxFinanceNote")}</p>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
      {preview ? (
        <>
          <div className="panel" aria-live="polite">
            <h3>{tr("paPreview")}</h3>
            <p>
              {tr(
                preview.existing_payment ? "paConfirmAllocation" : "paAmount",
              )}
              : <b>{M(preview.amount_minor)}</b>
            </p>
            {preview.allocations.map((a) => (
              <div className="due-line" key={a.due_id}>
                <div>
                  <strong>{a.title}</strong>
                  <small>{formatDate(a.due_date)}</small>
                  <small>
                    {tr("paRemaining")}: {M(a.remaining_after_minor)}
                  </small>
                </div>
                <b>{M(a.amount_minor)}</b>
              </div>
            ))}
            {BigInt(preview.unallocated_minor) > 0n && (
              <p className="notice">
                {tr("paNotAllocated")}: {M(preview.unallocated_minor)}
              </p>
            )}
            <Disclosure>
              <p>
                {tr("paDebtAfter")}:{" "}
                <strong>{M(preview.debt_after_minor)}</strong>
              </p>
            </Disclosure>
          </div>
          <button
            disabled={busy}
            onClick={() =>
              void command.run(paymentId ? "allocate" : "repay", {
                ...payload(),
                expected: preview.token,
              })
            }
          >
            {tr(preview.existing_payment ? "paConfirmAllocation" : "paConfirm")}
          </button>
          <button
            disabled={busy}
            className="quiet"
            onClick={() => setPreview(null)}
          >
            {tr("paChangePreview")}
          </button>
        </>
      ) : (
        <>
          <label>
            {tr("paChooseCard")}
            <select
              value={card}
              disabled={busy}
              onChange={(e) => setCard(e.target.value)}
            >
              {data.profiles.map((p) => (
                <option key={p.card_id} value={p.card_id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {loading ? (
            <p role="status">{tr("ccLoading")}</p>
          ) : !state ? (
            <button onClick={() => setRetry((n) => n + 1)}>
              {tr("paRefresh")}
            </button>
          ) : (
            <>
              {intent.dueIds?.length === 1 && (
                <div className="form-context">
                  {state.targets
                    .filter((d) => intent.dueIds!.includes(d.id))
                    .map((d) => (
                      <div key={d.id}>
                        <strong>{d.title}</strong>
                        <small>{formatDate(d.due_date)}</small>
                        <small>
                          {tr("paLeft")}: <b>{M(d.remaining_minor)}</b>
                        </small>
                      </div>
                    ))}
                </div>
              )}
              {BigInt(state.unallocated_minor) > 0n && (
                <p className="notice">
                  {tr("uxRecordedAvailable")}:{" "}
                  <b>{M(state.unallocated_minor)}</b>
                </p>
              )}
              <Disclosure
                label={tr("uxPaymentDetails")}
                open={!intent.dueIds?.length || !!paymentId}
              >
                <p className="small muted">{tr("paSelected")}</p>
                {sortNewestFirst<RepaymentTarget & { created_at?: string }>(
                  state.targets.filter((d) => BigInt(d.remaining_minor) > 0n),
                  (d) => d.purchase_date,
                ).map((d) => (
                  <div className="repayment-choice" key={d.id}>
                    <label className="check">
                      <input
                        type="checkbox"
                        disabled={busy}
                        checked={d.id in selected}
                        onChange={(e) =>
                          changeSelection(
                            d.id,
                            e.target.checked
                              ? moneyInput(d.remaining_minor)
                              : null,
                          )
                        }
                      />
                      <span>
                        {d.title}
                        {d.periods > 1 ? ` · ${d.sequence}/${d.periods}` : ""}
                        <small>
                          {tr("opDate")}: {formatDate(d.purchase_date)} ·{" "}
                          {tr("paDue")}: {formatDate(d.due_date)} ·{" "}
                          {tr("paRemaining")}: {M(d.remaining_minor)}
                        </small>
                      </span>
                    </label>
                    {d.id in selected && (
                      <label>
                        {tr("paAllocationAmount")}
                        <input
                          inputMode="decimal"
                          value={selected[d.id]}
                          onChange={(e) =>
                            changeSelection(d.id, e.target.value)
                          }
                        />
                      </label>
                    )}
                  </div>
                ))}
                {state.targets.length === 0 && <p>{tr("paNoDues")}</p>}
                {state.unallocated_payments.length > 0 && (
                  <label>
                    {tr("paUseExisting")}
                    <select
                      aria-label={tr("paUseExisting")}
                      value={paymentId}
                      onChange={(e) => setPaymentId(e.target.value)}
                    >
                      <option value="">{tr("paNewPayment")}</option>
                      {state.unallocated_payments.map((p) => (
                        <option key={p.id} value={p.id}>
                          {formatDate(p.event_date)} · {M(p.remaining_minor)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </Disclosure>
              <label>
                {tr(paymentId ? "paTotalAllocation" : "paAmount")}
                <input
                  required
                  inputMode="decimal"
                  autoFocus={!!intent.partial}
                  placeholder={intent.partial ? "0.00" : undefined}
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    if (Object.keys(selected).length === 1)
                      setSelected({
                        [Object.keys(selected)[0]]: e.target.value,
                      });
                  }}
                />
              </label>
              {!paymentId && (
                <>
                  <label>
                    {tr("m381")}
                    <select
                      aria-label={tr("m381")}
                      value={channel}
                      onChange={(e) => setChannel(e.target.value)}
                    >
                      <option value="debit">{tr("debit")}</option>
                      <option value="cash">{tr("cash")}</option>
                    </select>
                  </label>
                  <div
                    onChange={(e) => {
                      const el = e.target as HTMLInputElement;
                      if (el.name === "repayment_date") setDate(el.value);
                    }}
                  >
                    <CalendarField
                      label={tr("paPaymentDate")}
                      name="repayment_date"
                      defaultValue={date}
                      max={cairoDate()}
                    />
                  </div>
                  <Disclosure label={tr("notesOptional")}>
                    <div
                      onChange={(e) =>
                        setNotes(
                          (e.target as unknown as HTMLTextAreaElement).value,
                        )
                      }
                    >
                      <NotesField initialValue={notes} />
                    </div>
                  </Disclosure>
                </>
              )}
              <button disabled={busy} onClick={() => void getPreview()}>
                {tr("paPreview")}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
