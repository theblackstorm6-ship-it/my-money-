import { useState } from "react";
import { supabase } from "../../lib/supabase/client";
import { t, formatDate, formatRecordedTime } from "../../lib/i18n";
import { sortNewestFirst } from "../../lib/financial/recorded-order";
import { ItemNotes } from "../../components/ui/ItemNotes";
import { ErrorMessage } from "../../components/ui/State";
import {
  displayMoney as M,
  type SalarySnapshot,
  type SmartIntent,
} from "./model";
/** The monthly snapshot contains one row per real payment, not one per allocation. */
export function RecordedRepayments({
  data,
  onAdd,
}: {
  data: SalarySnapshot;
  onAdd: (intent: SmartIntent) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const payments = sortNewestFirst(
    [
      ...new Map(
        data.payments
          .filter((p) => p.source === "credit")
          .map((p) => [p.id, p]),
      ).values(),
    ],
    (p) => p.payment_date,
  );
  if (!payments.length) return null;
  async function open(id: string, type: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await supabase!.rpc("credit_event_details", { p_event_id: id });
      if (r.error) setError(t("ccLoadError"));
      else onAdd({ type, event: r.data });
    } catch {
      setError(t("ccLoadError"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className="panel recorded-repayments"
      aria-label={t("rpRecorded")}
      aria-busy={busy}
    >
      <h2>{t("rpRecorded")}</h2>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      {payments.map((p) => (
        <article key={p.id} data-payment-id={p.id}>
          <div className="due-line">
            <strong>
              {data.profiles.find((c) => c.card_id === p.card_id)?.name ??
                p.title}
            </strong>
            <b>{M(p.amount_minor)}</b>
          </div>
          <small>
            {t("opDate")}: {formatDate(p.payment_date)} ·{" "}
            {t(p.payment_channel === "cash" ? "cash" : "debit")}
          </small>
          {p.created_at && (
            <small>
              {t("paRecorded")}: {formatRecordedTime(p.created_at)}
            </small>
          )}
          <ItemNotes entity="credit_event" id={p.card_event_id ?? p.id} />
          {p.reversed ? (
            <p className="badge">{t("rpCancelled")}</p>
          ) : (
            <div className="row-actions">
              <button
                disabled={busy}
                onClick={() =>
                  void open(p.card_event_id ?? p.id, "credit_correct")
                }
              >
                {t("rpEdit")}
              </button>
              <button
                disabled={busy}
                className="quiet danger"
                onClick={() =>
                  void open(p.card_event_id ?? p.id, "credit_cancel")
                }
              >
                {t("rpCancel")}
              </button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
