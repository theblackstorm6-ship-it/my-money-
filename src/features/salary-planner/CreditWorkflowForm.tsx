import { Disclosure } from "../../components/ui/Disclosure";
import { likelyDuplicates } from "../../lib/financial/duplicates";
import { CalendarField } from "../../components/ui/CalendarField";
import { useEffect, useRef, useState } from "react";
import { t as tr, formatDate } from "../../lib/i18n";
import { supabase } from "../../lib/supabase/client";
import { useCommand } from "../../hooks/useRows";
import { NotesField, ItemNotes } from "../../components/ui/ItemNotes";
import { ErrorMessage } from "../../components/ui/State";
import { cairoDate } from "../../lib/financial/dates";
import { parseMoney } from "../../lib/financial/money";
import type { Account } from "../../types";
import {
  displayMoney as M,
  type CreditEvent,
  type SmartIntent,
  type SalarySnapshot,
} from "./model";
export type ReliableCreditEvent = CreditEvent & {
  category?: string | null;
  notes?: string;
  funding_account_id?: string | null;
  settlement_channel?: "cash" | "debit" | null;
  net_minor: string;
  paid_minor: string;
  refunded_minor: string;
  protected: boolean;
  fingerprint: string;
  dues: CreditDue[];
};
export type CreditDue = {
  id: string;
  due_date: string;
  gross_minor: string;
  remaining_minor: string;
  paid_minor: string;
  sequence: number;
};
export type CardDetails = {
  version: number;
  as_of: string;
  profile: SalarySnapshot["profiles"][number];
  next_closing: string;
  next_due?: string | null;
  statement: null | {
    id: string;
    closing_minor: string;
    remaining_minor: string;
    minimum_minor: string | null;
    bank_reported: boolean | null;
    due_date: string;
    end_date: string;
  };
  events: ReliableCreditEvent[];
};
const inputMoney = (value: string | number | bigint | undefined) => {
  const n = BigInt(value ?? 0);
  return `${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
};
export function CreditWorkflowForm({
  intent,
  type,
  data,
  accounts,
  onDone,
  onClose,
  onBusyChange,
  template = false,
}: {
  intent: SmartIntent;
  type: string;
  data: SalarySnapshot;
  accounts: Account[];
  onDone: () => Promise<void>;
  onClose: () => void;
  onBusyChange?: (busy: boolean) => void;
  template?: boolean;
}) {
  const [checking, setChecking] = useState(false),
    [duplicateSignature, setDuplicateSignature] = useState(""),
    [duplicateApproved, setDuplicateApproved] = useState(false);
  const flight = useRef(false),
    lastAttempt = useRef("");
  const [event, setEvent] = useState<ReliableCreditEvent | null>(null),
    [loading, setLoading] = useState(!!intent.event),
    [loadError, setLoadError] = useState(""),
    [validationError, setValidationError] = useState("");
  const [cardId, setCardId] = useState(
    intent.event?.card_id ??
      intent.accountId ??
      data.profiles[0]?.card_id ??
      "",
  );
  const [cancelRequested, setCancelRequested] = useState(false);
  const mode = cancelRequested
    ? "cancel"
    : ["credit_correct", "credit_reschedule"].includes(type)
      ? "edit"
      : type === "credit_cancel"
        ? "cancel"
        : type === "credit_stop"
          ? "stop"
          : type === "credit_details"
            ? "details"
            : type === "credit_statement"
              ? "statement"
              : type === "credit_repay"
                ? intent.event
                  ? "edit"
                  : "repay"
                : type === "credit_refund"
                  ? intent.event?.kind === "refund"
                    ? "edit"
                    : "refund"
                  : type === "credit_installment"
                    ? "installment"
                    : "purchase";
  const command = useCommand("credit_workflow_command", async () => {
    try {
      await onDone();
    } finally {
      onClose();
    }
  });
  const busy = command.busy || checking;
  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);
  useEffect(() => () => onBusyChange?.(false), [onBusyChange]);
  useEffect(() => {
    let live = true;
    if (!intent.event) return;
    setLoading(true);
    setLoadError("");
    void supabase!
      .rpc("credit_event_details", { p_event_id: intent.event.id })
      .then((r) => {
        if (!live) return;
        if (r.error) setLoadError(tr("ccLoadError"));
        else setEvent(r.data as ReliableCreditEvent);
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [intent.event?.id]);
  if (loading) return <p role="status">{tr("ccLoading")}</p>;
  if (loadError) return <ErrorMessage>{loadError}</ErrorMessage>;
  const schedule =
    event?.dues.filter((d) => BigInt(d.remaining_minor) > 0n) ?? [];
  if (mode === "details" && event)
    return (
      <section className="panel">
        <h2>{event.title}</h2>
        <p>
          {tr("opDate")}: {formatDate(event.event_date)}
        </p>
        <ItemNotes entity="credit_event" id={event.id} />
        <p>
          {tr("ccRecordedTotal")}: {M(event.amount_minor)}
        </p>
        <p>
          {tr(event.kind === "repayment" ? "rpOriginal" : "ccNetTotal")}:{" "}
          {M(event.net_minor)}
        </p>
        <p>
          {tr("ccPaid")}: {M(event.paid_minor)}
        </p>
        <p>
          {tr("ccRefunded")}: {M(event.refunded_minor)}
        </p>
        <p>
          {tr("ccCategory")}: {event.category || tr("ccNotSet")}
        </p>
        <p>
          {tr("ccScheduleLeft")}: {schedule.length}
        </p>
        {event.dues.map((d) => (
          <div className="due-line" key={d.id}>
            <span>{formatDate(d.due_date)}</span>
            <strong>{M(d.gross_minor)}</strong>
            <small>
              {tr("ccOutstanding")}: {M(d.remaining_minor)}
            </small>
          </div>
        ))}
        <p className="small muted">{tr("ccAuditExplanation")}</p>
      </section>
    );
  const reschedule = type === "credit_reschedule";
  const destructive = mode === "cancel" || mode === "stop";
  const selectedPayment =
    mode === "edit" &&
    event?.kind === "repayment" &&
    event.allocation_mode === "selected";
  const fundingChannel =
    event?.settlement_channel ??
    (accounts.find((a) => a.id === event?.funding_account_id)?.kind === "cash"
      ? "cash"
      : "debit");
  const refundCancellation =
    mode === "stop" ||
    (!!event?.protected && ["purchase", "installment"].includes(event.kind));
  return (
    <form
      key={event?.fingerprint ?? type}
      onSubmit={async (e) => {
        e.preventDefault();
        if (flight.current) return;
        flight.current = true;
        setChecking(true);
        setValidationError("");
        try {
          const f = new FormData(e.currentTarget);
          const payload: Record<string, unknown> = {
            card_id: cardId,
            planner: data.planner_version === 12,
            payment_channel: f.get("payment_channel") || "debit",
            date: f.get("date") || cairoDate(),
            notes: String(f.get("notes") ?? ""),
          };
          if (event) {
            payload.event_id = event.id;
            payload.expected = event.fingerprint;
          }
          if (!destructive) {
            payload.amount_minor = parseMoney(String(f.get("amount") ?? "0"));
            payload.title = String(f.get("title") ?? event?.title ?? "");
            payload.category = String(
              f.get("category") ?? event?.category ?? "",
            );
          }
          if (mode === "repay")
            payload.allow_credit = f.get("allow_credit") === "on";
          if (f.get("account_id")) payload.account_id = f.get("account_id");
          if (f.get("periods")) payload.periods = Number(f.get("periods"));
          if (f.get("first_due")) payload.first_due = f.get("first_due");
          if (f.get("fee"))
            payload.fee_minor = parseMoney(String(f.get("fee")));
          if (f.get("interest"))
            payload.interest_minor = parseMoney(String(f.get("interest")));
          if (destructive) payload.confirmed = f.get("confirmed") === "on";
          if (mode === "statement") {
            payload.start_date = f.get("start_date");
            payload.end_date = f.get("end_date");
            payload.due_date = f.get("due_date");
            if (f.get("minimum"))
              payload.minimum_minor = parseMoney(String(f.get("minimum")));
          }
          const signature = JSON.stringify(payload);
          if (
            lastAttempt.current !== signature &&
            (!event || mode === "refund") &&
            ["purchase", "installment", "repay", "refund"].includes(mode)
          ) {
            const month = String(payload.date).slice(0, 7),
              next = new Date(
                Date.UTC(
                  Number(month.slice(0, 4)),
                  Number(month.slice(5, 7)),
                  1,
                ),
              )
                .toISOString()
                .slice(0, 10);
            const kind = mode === "repay" ? "repayment" : mode;
            let query = supabase!
              .from("credit_events")
              .select("id,title,amount_minor,event_date,periods")
              .eq("card_id", cardId)
              .eq("kind", kind)
              .eq("cancelled", false)
              .gte("event_date", month + "-01")
              .lt("event_date", next)
              .eq("amount_minor", payload.amount_minor);
            if (mode === "refund" && event)
              query = query.eq("reference_id", event.id);
            if (mode === "installment")
              query = query.eq("periods", Number(payload.periods ?? 1));
            const rows = await query;
            if (rows.error) setValidationError(tr("duplicateCheckUnavailable"));
            const same =
              likelyDuplicates(
                {
                  id: "",
                  title:
                    kind === "repayment" || kind === "refund"
                      ? kind
                      : String(payload.title),
                  amount_minor: String(payload.amount_minor),
                  month,
                  recurring: false,
                },
                (rows.data ?? []).map((r) => ({
                  id: r.id,
                  title:
                    kind === "repayment" || kind === "refund" ? kind : r.title,
                  amount_minor: r.amount_minor,
                  month: r.event_date,
                  recurring: false,
                })),
              ).length > 0;
            if (
              same &&
              !(duplicateSignature === signature && duplicateApproved)
            ) {
              setDuplicateSignature(signature);
              setDuplicateApproved(false);
              return;
            }
          }
          lastAttempt.current = signature;
          await command.run(mode, payload);
        } catch {
          setValidationError(tr("ccInvalidError"));
        } finally {
          flight.current = false;
          setChecking(false);
        }
      }}
    >
      <fieldset disabled={busy} className="smart-fields">
        {duplicateSignature && (
          <div role="status" className="notice">
            <p>{tr("duplicateWarning")}</p>
            <label className="check-label">
              <input
                type="checkbox"
                checked={duplicateApproved}
                onChange={(e) => setDuplicateApproved(e.target.checked)}
              />
              {tr("duplicateConfirm")}
            </label>
          </div>
        )}
        {event && (
          <div className="form-context">
            <strong>{event.title}</strong>
            {event.kind === "repayment" && (
              <small>{formatDate(event.event_date)}</small>
            )}
            <p>
              {tr(event.kind === "repayment" ? "rpOriginal" : "ccNetTotal")}:{" "}
              {M(event.net_minor)}
            </p>
            {event.protected && !destructive && !selectedPayment && (
              <p>
                {tr(
                  ["purchase", "installment", "opening"].includes(event.kind)
                    ? "ccProtectedExplanation"
                    : "ccReplacementExplanation",
                )}
              </p>
            )}
          </div>
        )}
        {selectedPayment && (
          <div className="notice">
            <p>{tr("rpSelectedEdit")}</p>
            <input
              type="hidden"
              name="payment_channel"
              value={fundingChannel}
            />
            <button
              type="button"
              className="quiet danger"
              onClick={() => setCancelRequested(true)}
            >
              {tr("rpCancel")}
            </button>
          </div>
        )}
        {destructive ? (
          <>
            {event?.kind === "repayment" ? (
              <p>
                {tr("rpEffect", {
                  amount: M(event.amount_minor),
                  date: formatDate(event.event_date),
                })}
              </p>
            ) : (
              <p>
                {tr(
                  mode === "stop"
                    ? "ccStopExplanation"
                    : refundCancellation
                      ? "ccCancelProtected"
                      : event?.kind === "repayment"
                        ? "ccCancelPayment"
                        : event?.kind === "refund"
                          ? "ccCancelRefund"
                          : "ccCancelUnpaid",
                )}
              </p>
            )}
            <label className="check-label">
              <input name="confirmed" type="checkbox" required />
              {tr(
                event?.kind === "repayment"
                  ? "rpConfirm"
                  : refundCancellation
                    ? "ccRefundConfirmed"
                    : "ccCancelConfirmed",
              )}
            </label>
          </>
        ) : (
          <>
            {!event && mode !== "statement" && (
              <label>
                {tr("m336")}
                <select
                  name="card_id"
                  aria-label={tr("m336")}
                  value={cardId}
                  onChange={(e) => setCardId(e.target.value)}
                  required
                >
                  {data.profiles.map((p) => (
                    <option key={p.card_id} value={p.card_id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {mode === "statement" ? (
              <>
                <p>{tr("ccStatementExplanation")}</p>
                <CalendarField
                  label={tr("ccPeriodStart")}
                  name="start_date"
                  required
                  max={cairoDate()}
                />
                <CalendarField
                  label={tr("ccPeriodEnd")}
                  name="end_date"
                  required
                  max={cairoDate()}
                />
                <CalendarField
                  label={tr("ccPaymentDue")}
                  name="due_date"
                  required
                />
              </>
            ) : (
              <>
                {mode !== "repay" && mode !== "refund" && (
                  <label>
                    {tr(
                      event?.kind === "repayment"
                        ? "descriptionName"
                        : "purchaseName",
                    )}
                    <input
                      name="title"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      defaultValue={
                        event?.title ?? (template ? tr("m328") : "")
                      }
                      required
                      maxLength={120}
                    />
                  </label>
                )}
                <CalendarField
                  label={tr("m388")}
                  name="date"
                  readOnly={reschedule || selectedPayment}
                  defaultValue={event?.event_date ?? cairoDate()}
                  max={cairoDate()}
                  required
                />
              </>
            )}
            <label>
              {tr("m052")} {tr("m368")}
              <input
                name="amount"
                readOnly={
                  reschedule || selectedPayment || event?.kind === "opening"
                }
                inputMode="decimal"
                dir="ltr"
                defaultValue={
                  event
                    ? inputMoney(
                        mode === "refund"
                          ? event.net_minor
                          : ["purchase", "installment"].includes(event.kind)
                            ? event.net_minor
                            : event.amount_minor,
                      )
                    : mode === "repay"
                      ? inputMoney(
                          BigInt(
                            data.profiles.find((p) => p.card_id === cardId)
                              ?.balance_minor ?? 0,
                          ) < 0n
                            ? -BigInt(
                                data.profiles.find((p) => p.card_id === cardId)
                                  ?.balance_minor ?? 0,
                              )
                            : 0,
                        )
                      : undefined
                }
                required
              />
            </label>
            {(mode === "repay" ||
              (mode === "edit" && event?.kind === "repayment")) &&
              (data.planner_version === 12 ? (
                <label>
                  {tr("m381")}
                  <select
                    disabled={selectedPayment}
                    name="payment_channel"
                    aria-label={tr("m381")}
                    defaultValue={
                      event?.settlement_channel ??
                      (accounts.find((a) => a.id === event?.funding_account_id)
                        ?.kind === "cash"
                        ? "cash"
                        : "debit")
                    }
                  >
                    <option value="debit">{tr("debit")}</option>
                    <option value="cash">{tr("cash")}</option>
                  </select>
                </label>
              ) : (
                <label>
                  {tr("m335")}
                  <select
                    name="account_id"
                    aria-label={tr("m335")}
                    defaultValue={
                      event?.funding_account_id ??
                      accounts.find((a) => a.kind !== "credit_card")?.id ??
                      ""
                    }
                    required
                  >
                    <option value="">{tr("ccChooseAccount")}</option>
                    {accounts
                      .filter((a) => a.kind !== "credit_card")
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))}
                  </select>
                  <span className="small muted">{tr("plannerUpgrade")}</span>
                </label>
              ))}
            {(mode === "installment" || (mode === "edit" && reschedule)) && (
              <>
                <label>
                  {tr("m385")}
                  <input
                    name="periods"
                    type="number"
                    min="1"
                    max="120"
                    required
                    defaultValue={
                      event
                        ? Math.max(
                            1,
                            schedule.filter(
                              (d) =>
                                d.due_date >= cairoDate().slice(0, 7) + "-01",
                            ).length,
                          )
                        : undefined
                    }
                  />
                </label>
                <CalendarField
                  label={tr("ccFirstInstallment")}
                  name="first_due"
                  required
                  defaultValue={
                    schedule.find(
                      (d) => d.due_date >= cairoDate().slice(0, 7) + "-01",
                    )?.due_date
                  }
                />
                {mode === "installment" && (
                  <details>
                    <summary>{tr("ccExplicitCharges")}</summary>
                    <label>
                      {tr("ccFees")}
                      <input name="fee" inputMode="decimal" />
                    </label>
                    <label>
                      {tr("ccInterest")}
                      <input name="interest" inputMode="decimal" />
                    </label>
                  </details>
                )}
              </>
            )}
            {mode === "statement" ? (
              <label>
                {tr("ccMinimumOptional")}
                <input name="minimum" inputMode="decimal" />
              </label>
            ) : (
              mode !== "repay" &&
              mode !== "refund" && (
                <details>
                  <summary>{tr("ccOptionalDetails")}</summary>
                  <label>
                    {tr("ccCategory")}
                    <input
                      name="category"
                      maxLength={80}
                      defaultValue={
                        event?.category ?? (template ? "finance" : "")
                      }
                    />
                  </label>
                </details>
              )
            )}
          </>
        )}
        {mode === "repay" && (
          <details>
            <summary>{tr("ccOptionalDetails")}</summary>
            <label className="check-label">
              <input name="allow_credit" type="checkbox" />
              {tr("ccAllowCredit")}
            </label>
          </details>
        )}
        <Disclosure label={tr("notesOptional")} open={!!event?.notes}>
          <NotesField
            initialValue={event?.notes}
            target={
              event ? { entity: "credit_event", id: event.id } : undefined
            }
          />
        </Disclosure>
        {validationError && <ErrorMessage>{validationError}</ErrorMessage>}
        {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
        <button className="primary" disabled={busy || !navigator.onLine}>
          {tr(
            destructive
              ? refundCancellation
                ? "ccConfirmRefund"
                : "ccConfirmCancel"
              : "m421",
          )}
        </button>
      </fieldset>
    </form>
  );
}
