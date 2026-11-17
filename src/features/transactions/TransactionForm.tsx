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
      if (!opening && amount === 0) throw new Error("أدخل مبلغاً أكبر من صفر");
      const payload = {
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
        throw new Error("اختر حسابين مختلفين");
      const signature = JSON.stringify(payload);
      if (!pending.current || pending.current.signature !== signature)
        pending.current = { key: crypto.randomUUID(), signature };
      setBusy(true);
      const uid = await beginMutation(pending.current.key, "post_transaction");
      const { error } = await supabase.rpc("post_transaction", {
        p_key: pending.current.key,
        ...payload,
      });
      if (error)
        throw new Error(
          "لم يتأكد الحفظ. تحقق من الاتصال والصلاحيات ثم أعد المحاولة بنفس البيانات.",
        );
      finishMutation(uid, pending.current.key);
      pending.current = null;
      await onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذر الحفظ");
    } finally {
      setBusy(false);
    }
  }
  const select = (name: string, label: string) => (
    <label>
      {label}
      <select name={name} required>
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
        <h2>{opening ? "حساب جديد" : "تسجيل معاملة"}</h2>
        <button className="quiet" onClick={onCancel} disabled={busy}>
          إغلاق
        </button>
      </div>
      <form onSubmit={submit}>
        {opening ? (
          <>
            <label>
              اسم الحساب
              <input name="name" required maxLength={80} autoComplete="off" />
            </label>
            <label>
              نوع الحساب
              <select name="accountKind">
                <option value="cash">نقدي</option>
                <option value="bank">بنكي</option>
                {!cashOnly && <option value="credit_card">بطاقة ائتمان</option>}
              </select>
            </label>
            <p className="muted">
              رصيد البطاقة الافتتاحي هو المبلغ المستحق عليك.
            </p>
          </>
        ) : (
          <label>
            نوع المعاملة
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="expense">مصروف</option>
              <option value="income">دخل</option>
              <option value="transfer">تحويل</option>
            </select>
          </label>
        )}
        {!opening && kind !== "income" && select("source", "من حساب")}
        {!opening && kind !== "expense" && select("destination", "إلى حساب")}
        <label>
          {opening ? "الرصيد الافتتاحي" : "المبلغ"} · ج.م
          <input
            name="amount"
            inputMode="decimal"
            required
            placeholder="0.00"
            dir="ltr"
          />
        </label>
        <label>
          وصف اختياري
          <input name="description" maxLength={240} />
        </label>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        <button className="primary" disabled={busy}>
          {busy ? "جارٍ الحفظ…" : "حفظ"}
        </button>
        <p className="muted small">
          يُحفظ القيد بأمان عند الاتصال. عند فشل الاتصال، أعد المحاولة قبل إغلاق
          النموذج.
        </p>
      </form>
    </section>
  );
}
