import { NotesField, useNotes } from "../../components/ui/ItemNotes";
import { t as tr } from "../../lib/i18n";
import { useRef, useState } from "react";
import { supabase } from "../../lib/supabase/client";
import { parseMoney } from "../../lib/financial/money";
import type { Account } from "../../types";
import { beginMutation, finishMutation } from "../../lib/financial/recovery";
import { ErrorMessage } from "../../components/ui/State";
export function TransactionForm({
  accounts,
  onDone,
  onCancel,
  opening = false,
  cashOnly = false,
}: {
  accounts: Account[];
  onDone: () => Promise<void>;
  onCancel: () => void;
  opening?: boolean;
  cashOnly?: boolean;
}) {
  const { ready: notesReady } = useNotes();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [kind, setKind] = useState("expense");
  const pending = useRef<{ key: string; signature: string } | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !supabase) return;
    setError("");
    const f = new FormData(e.currentTarget);
    try {
      const amount = parseMoney(String(f.get("amount")));
      if (!opening && amount === 0) throw new Error(tr("m544"));
      const payload = {
        ...(notesReady ? { p_notes: String(f.get("notes") ?? "") } : {}),
        p_kind: opening ? "opening" : kind,
        p_amount: amount,
        p_source:
          !opening && kind !== "income" ? String(f.get("source")) : null,
        p_destination:
          !opening && kind !== "expense" ? String(f.get("destination")) : null,
        p_description: String(f.get("description") ?? ""),
        p_account_name: opening ? String(f.get("name")) : null,
        p_account_kind: opening ? String(f.get("accountKind")) : null,
      };
      if (
        kind === "transfer" &&
        payload.p_source === payload.p_destination &&
        !opening
      )
        throw new Error(tr("m545"));
      const signature = JSON.stringify(payload);
      if (!pending.current || pending.current.signature !== signature)
        pending.current = { key: crypto.randomUUID(), signature };
      setBusy(true);
      const uid = await beginMutation(pending.current.key, "post_transaction");
      const { error } = await supabase.rpc(
        notesReady ? "post_transaction_with_notes" : "post_transaction",
        {
          p_key: pending.current.key,
          ...payload,
        },
      );
      if (error) throw new Error(tr("m546"));
      finishMutation(uid, pending.current.key);
      pending.current = null;
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("m547"));
    } finally {
      setBusy(false);
    }
  }
  const select = (name: string, label: string) => (
    <label>
      {label}
      <select aria-label={label} name={name} required>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="panel">
      <div className="section-head">
        <h2>{opening ? tr("m548") : tr("m549")}</h2>
        <button className="quiet" onClick={onCancel} disabled={busy}>
          {tr("m550")}
        </button>
      </div>
      <form onSubmit={submit}>
        {opening ? (
          <>
            <label>
              {tr("m551")}
              <input name="name" required maxLength={80} autoComplete="off" />
            </label>
            <label>
              {tr("m552")}
              <select aria-label={tr("m552")} name="accountKind">
                <option value="cash">{tr("m033")}</option>
                <option value="bank">{tr("m553")}</option>
                {!cashOnly && <option value="credit_card">{tr("m554")}</option>}
              </select>
            </label>
            <p className="muted">{tr("m555")}</p>
          </>
        ) : (
          <label>
            {tr("m556")}
            <select
              aria-label={tr("m556")}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="expense">{tr("m185")}</option>
              <option value="income">{tr("m184")}</option>
              <option value="transfer">{tr("m557")}</option>
            </select>
          </label>
        )}
        <NotesField />
        {!opening && kind !== "income" && select("source", tr("m558"))}
        {!opening && kind !== "expense" && select("destination", tr("m391"))}
        <label>
          {opening ? tr("m559") : tr("m052")} {tr("m368")}
          <input
            name="amount"
            inputMode="decimal"
            required
            placeholder="0.00"
            dir="ltr"
          />
        </label>
        <label>
          {tr("m560")}
          <input name="description" maxLength={240} />
        </label>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <button className="primary" disabled={busy}>
          {busy ? tr("m418") : tr("m561")}
        </button>
        <p className="muted small">{tr("m562")}</p>
      </form>
    </section>
  );
}
