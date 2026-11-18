import { useEffect, useState } from "react";
import { useRows, useCommand } from "../../hooks/useRows";
import { supabase } from "../../lib/supabase/client";
import { parseMoney } from "../../lib/financial/money";
import {
  displayMoney as M,
  methodName,
  type WishlistItem,
  type SalarySnapshot,
  type SmartIntent,
} from "./model";
import { Empty, ErrorMessage } from "../../components/ui/State";
export function Wishlist({
  month,
  data,
  revision,
  onAdd,
  onDone,
}: {
  month: string;
  data: SalarySnapshot;
  revision: number;
  onAdd: (i: SmartIntent) => void;
  onDone: () => Promise<void>;
}) {
  const list = useRows<WishlistItem>("salary_wishlist");
  const [scenario, setScenario] = useState<WishlistItem | null>(null),
    [result, setResult] = useState<SalarySnapshot | null>(null),
    [error, setError] = useState("");
  const [simMonth, setSimMonth] = useState(month),
    [amount, setAmount] = useState(""),
    [method, setMethod] = useState("cash"),
    [periods, setPeriods] = useState(3),
    [card, setCard] = useState("");
  const command = useCommand("salary_command", async () => {
    setScenario(null);
    setResult(null);
    await list.reload();
    await onDone();
  });
  useEffect(() => {
    void list.reload();
  }, [revision]);
  const openScenario = (w: WishlistItem) => {
    setScenario(w);
    setSimMonth(month);
    setAmount(String(w.amount_minor / 100));
    setMethod(w.method);
    setPeriods(w.periods);
    setCard(w.card_id ?? data.profiles[0]?.card_id ?? "");
    setResult(null);
    setError("");
  };
  const active = list.rows.filter((w) => !w.deleted_at && !w.cancelled_at);
  const cancelled = list.rows.filter((w) => !w.deleted_at && w.cancelled_at);
  async function simulate(e: React.FormEvent) {
    e.preventDefault();
    try {
      setError("");
      const r = await supabase!.rpc("salary_snapshot", {
        p_month: month + "-01",
        p_scenario: {
          wishlist_id: scenario!.id,
          month: simMonth + "-01",
          amount_minor: parseMoney(amount),
          method,
          periods,
          card_id: method === "cash" ? null : card,
        },
      });
      if (r.error) throw Error();
      setResult(r.data as SalarySnapshot);
    } catch {
      setError("تحقق من المبلغ والبطاقة والفترة ثم أعد التجربة.");
    }
  }
  return (
    <>
      <div className="section-intro">
        <div>
          <h1>قائمة الرغبات</h1>
          <p>جرّب قبل ما تلتزم. لا تؤثر الرغبات على الراتب إلا بعد اعتمادها.</p>
        </div>
        <button onClick={() => onAdd({ type: "wish_create" })}>＋ رغبة</button>
      </div>
      {[error, list.error, command.error].filter(Boolean).map((v, i) => (
        <ErrorMessage key={i}>{v}</ErrorMessage>
      ))}
      {list.loading ? (
        <p role="status">جارٍ التحميل…</p>
      ) : !active.length ? (
        <Empty>ما الذي تخطط لشرائه؟ أضفه وجرّب أثره على الأشهر القادمة.</Empty>
      ) : (
        active.map((w) => (
          <article className="wishlist-tile" key={w.id}>
            <div className="wish-visual">{w.emoji}</div>
            <div className="grow">
              <div className="section-head">
                <h2>{w.title}</h2>
                <strong>{M(w.amount_minor)}</strong>
              </div>
              <p>
                {methodName(w.method)}
                {w.method === "credit" ? " · " + w.periods + " أقساط" : ""}
              </p>
              {w.approved_series_id ? (
                <>
                  <button
                    className="quiet"
                    disabled={command.busy}
                    onClick={() => onAdd({ type: "wish_edit", wish: w })}
                  >
                    تعديل الرغبة
                  </button>
                  <span className="badge">
                    معتمد في {w.approved_month?.slice(0, 7)}
                  </span>
                  <button
                    className="quiet"
                    disabled={command.busy}
                    onClick={() =>
                      void command.run("wish_unapprove", { id: w.id })
                    }
                  >
                    إلغاء الاعتماد إن لم يُدفع
                  </button>
                </>
              ) : (
                <div className="row-actions">
                  <button
                    className="primary small-button"
                    onClick={() => openScenario(w)}
                  >
                    جرّب الأثر
                  </button>
                  <button
                    disabled={command.busy || !navigator.onLine}
                    onClick={() =>
                      void command.run("wish_approve", {
                        id: w.id,
                        month: month + "-01",
                      })
                    }
                  >
                    اعتماد في {month}
                  </button>
                  <button
                    className="quiet"
                    onClick={() => onAdd({ type: "wish_edit", wish: w })}
                  >
                    تعديل
                  </button>
                </div>
              )}
              <button
                className="quiet danger"
                disabled={command.busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "إلغاء الرغبة وبقية خطتها غير المؤكدة؟ المدفوعات السابقة تبقى محفوظة.",
                    )
                  )
                    void command.run("wish_cancel", { id: w.id });
                }}
              >
                إلغاء الرغبة
              </button>
              <button
                className="quiet danger"
                disabled={command.busy}
                onClick={() => {
                  if (window.confirm("حذف الرغبة وإلغاء بندها إن لم يُدفع؟"))
                    void command.run("wish_delete", { id: w.id });
                }}
              >
                حذف الرغبة
              </button>
            </div>
          </article>
        ))
      )}
      {cancelled.length > 0 && (
        <section className="panel">
          <h2>رغبات ملغاة</h2>
          {cancelled.map((w) => (
            <article className="wishlist-tile" key={w.id}>
              <div className="grow">
                <h3>{w.title}</h3>
                <span className="badge">ملغاة — التاريخ المؤكد محفوظ</span>
                <div className="row-actions">
                  <button onClick={() => onAdd({ type: "wish_edit", wish: w })}>
                    تعديل
                  </button>
                  <button
                    className="quiet danger"
                    disabled={command.busy}
                    onClick={() => {
                      if (window.confirm("حذف الرغبة الملغاة من القائمة؟"))
                        void command.run("wish_delete", { id: w.id });
                    }}
                  >
                    حذف
                  </button>
                  <button
                    disabled={command.busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          "إعادة الرغبة وخطتها غير المدفوعة إن وجدت؟",
                        )
                      )
                        void command.run("wish_restore", { id: w.id });
                    }}
                  >
                    استعادة
                  </button>
                </div>
              </div>
            </article>
          ))}
        </section>
      )}
      {scenario && (
        <section className="panel scenario-panel">
          <div className="section-head">
            <h2>تجربة: {scenario.title}</h2>
            <button className="quiet" onClick={() => setScenario(null)}>
              إغلاق التجربة
            </button>
          </div>
          <p>هذه تجربة فقط. لا تنشئ التزاماً أو معاملة.</p>
          <form onSubmit={simulate}>
            <label>
              شهر الشراء
              <input
                type="month"
                value={simMonth}
                onChange={(e) => {
                  setSimMonth(e.target.value);
                  setResult(null);
                }}
                required
              />
            </label>
            <label>
              المبلغ التجريبي
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setResult(null);
                }}
                required
              />
            </label>
            <label>
              طريقة الشراء
              <select
                value={method}
                onChange={(e) => {
                  setMethod(e.target.value);
                  setResult(null);
                }}
              >
                <option value="cash">نقدي</option>
                {data.profiles.length > 0 && (
                  <option value="visa">Visa · دفعة واحدة</option>
                )}
                {data.profiles.length > 0 && (
                  <option value="credit">Credit · تقسيط</option>
                )}
              </select>
            </label>
            {method !== "cash" && (
              <label>
                بطاقة التجربة
                <select
                  value={card}
                  onChange={(e) => {
                    setCard(e.target.value);
                    setResult(null);
                  }}
                  required
                >
                  <option disabled value="">
                    اختر بطاقة
                  </option>
                  {data.profiles.map((p) => (
                    <option key={p.card_id} value={p.card_id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {method === "credit" && (
              <label>
                عدد الأقساط التجريبية
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={periods}
                  onChange={(e) => {
                    setPeriods(Number(e.target.value));
                    setResult(null);
                  }}
                  required
                />
              </label>
            )}
            <button>حساب الأثر دون حفظ</button>
          </form>
          {result && (
            <div className="scenario-result">
              <p>متبقي الراتب في {month}</p>
              <strong>
                {M(data.remaining_minor)} ← {M(result.remaining_minor)}
              </strong>
              <p>المتاح بعد هامش الأمان: {M(result.safe_minor)}</p>
              <h3>التزامات الأشهر الناتجة</h3>
              {result.scenario_effects.map((e, i) => (
                <p key={i}>
                  {e.month.slice(0, 7)} · {M(e.amount_minor)}
                </p>
              ))}
              <button
                className="primary"
                disabled={command.busy}
                onClick={() =>
                  void command.run("wish_approve", {
                    id: scenario.id,
                    month: simMonth + "-01",
                    amount_minor: parseMoney(amount),
                    method,
                    periods: method === "credit" ? periods : 1,
                    card_id: method === "cash" ? null : card,
                  })
                }
              >
                اعتماد هذا السيناريو في شهر التجربة
              </button>
              <p className="footnote">
                التجربة لا تغير البيانات. الاعتماد يحفظ اختيارات هذا السيناريو
                كبند اختياري فقط، دون تأكيد شراء فعلي.
              </p>
            </div>
          )}
        </section>
      )}
    </>
  );
}
