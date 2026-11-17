import { useEffect, useMemo, useState } from "react";
import type { Account } from "../../types";
import { useRows } from "../../hooks/useRows";
import { currentMonth, cairoDate } from "../../lib/financial/dates";
import { money, parseMoney } from "../../lib/financial/money";
import {
  cardAvailable, forecastMonth, nextMonth, operationDueInMonth,
  type CardConfig, type CardOperation, type ForecastPlan, type ForecastSchedule,
} from "../../lib/financial/forecast";
import { ErrorMessage } from "../../components/ui/State";

type Preferences = {
  salaryMinor: number;
  cards: CardConfig[];
  operations: CardOperation[];
};
const STORAGE = "my-money:salary-forecast:v1";
const empty: Preferences = { salaryMinor: 0, cards: [], operations: [] };
function load(): Preferences {
  try {
    const raw = localStorage.getItem(STORAGE);
    if (!raw) return empty;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return empty;
    const p = value as Partial<Preferences>;
    return {
      salaryMinor: Number.isSafeInteger(p.salaryMinor) && (p.salaryMinor ?? 0) >= 0 ? p.salaryMinor! : 0,
      cards: Array.isArray(p.cards) ? p.cards : [],
      operations: Array.isArray(p.operations) ? p.operations : [],
    };
  } catch { return empty; }
}
function amount(raw: FormDataEntryValue | null) {
  const val = parseMoney(String(raw || "0"));
  if (val <= 0) throw new Error("اكتب مبلغ أكبر من صفر.");
  return val;
}
export function SalaryForecast({ accounts }: { accounts: Account[] }) {
  const plans = useRows<ForecastPlan>("plan_balances");
  const schedules = useRows<ForecastSchedule>("schedule_balances");
  const [month, setMonth] = useState(() => nextMonth(currentMonth()));
  const [prefs, setPrefs] = useState<Preferences>(load);
  const [error, setError] = useState("");
  const [cardId, setCardId] = useState("");
  const creditAccounts = accounts.filter((a) => a.kind === "credit_card");
  const [salaryInput, setSalaryInput] = useState("");
  useEffect(() => {
    localStorage.setItem(STORAGE, JSON.stringify(prefs));
  }, [prefs]);
  useEffect(() => {
    if (creditAccounts.length && !cardId) setCardId(creditAccounts[0].id);
  }, [creditAccounts, cardId]);
  const cards = useMemo(() => creditAccounts.map(a =>
    prefs.cards.find(c => c.id === a.id) || {
      id: a.id, name: a.name, limitMinor: 0, openingAvailableMinor: 0,
      statementDay: 25, dueDay: 15, dueMonthOffset: 1,
    }), [creditAccounts, prefs.cards]);
  const selected = cards.find(c => c.id === cardId);
  const summary = forecastMonth(
    month, plans.rows, schedules.rows, cards, prefs.operations, prefs.salaryMinor,
  );
  const updateCard = (next: CardConfig) =>
    setPrefs(p => ({ ...p, cards: [...p.cards.filter(c => c.id !== next.id), next] }));
  const addOperation = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      if (!selected) throw new Error("أضف حساب بطاقة ائتمان أولًا من الحسابات.");
      const type = String(f.get("type")) as CardOperation["type"];
      const periods = type === "installment" ? Number(f.get("periods")) : 1;
      if (!Number.isInteger(periods) || periods < 1 || periods > 120) throw new Error("عدد الأقساط غير صحيح.");
      const op: CardOperation = {
        id: crypto.randomUUID(), cardId: selected.id,
        title: String(f.get("title") || "").trim(),
        amountMinor: amount(f.get("amount")),
        date: String(f.get("date")),
        type, periods,
        firstDueMonth: String(f.get("firstDueMonth") || "") || undefined,
      };
      if (!op.title || !/^\d{4}-\d{2}-\d{2}$/.test(op.date))
        throw new Error("أدخل وصف العملية وتاريخها.");
      if (type !== "repayment" && selected.limitMinor > 0 && cardAvailable(selected, prefs.operations) < op.amountMinor)
        throw new Error("قيمة العملية أكبر من المتاح المسجل للكريدت.");
      setPrefs(p => ({ ...p, operations: [...p.operations, op] }));
      e.currentTarget.reset();
      setError("");
    } catch (err) { setError(err instanceof Error ? err.message : "تعذر إضافة العملية."); }
  };
  return (
    <>
      <section className="panel">
        <span className="eyebrow">💰 خطّط قبل ما تقبض</span>
        <h2>هيتبقّى كام من مرتب الشهر الجاي؟</h2>
        <label>الشهر اللي بتحسب له
          <input type="month" value={month} onChange={e => setMonth(e.target.value)} />
        </label>
        <label>المرتب الشهري المتوقع · ج.م
          <input inputMode="decimal" dir="ltr" placeholder="28500"
            value={salaryInput} onChange={e => setSalaryInput(e.target.value)}
          />
        </label>
        <button onClick={() => {
          try {
            const val = amount(salaryInput || String(prefs.salaryMinor / 100));
            setPrefs(p => ({ ...p, salaryMinor: val }));
            setError("");
          } catch { setError("اكتب مرتبًا صحيحًا."); }
        }}>حفظ المرتب المتوقع</button>
        <p className="muted small">
          المرتب المحفوظ ثابت لكل الشهور في النسخة دي. الدخل المتوقع في المخطط يُضاف إليه؛ لا تسجّل مرتبك مرتين.
        </p>
        <div className="account-grid">
          <article className="panel account"><span>💵 مرتب + دخل متوقع</span><h3>{money(summary.income)}</h3></article>
          <article className="panel account"><span>🏠 التزامات أساسية</span><h3>{money(summary.required)}</h3></article>
          <article className="panel account"><span>🛍️ اختياري ورفاهيات</span><h3>{money(summary.optional)}</h3></article>
          <article className="panel account"><span>📅 ديون وأقساط مجدولة</span><h3>{money(summary.scheduled)}</h3></article>
          <article className="panel account"><span>💳 مستحقات الكريدت المسجلة هنا</span><h3>{money(summary.cardDue)}</h3></article>
        </div>
        <section className="balance-card">
          <span>المتبقي المتوقع في {month}</span>
          <h2>{money(summary.remaining)}</h2>
          <p>{summary.remaining < 0 ? "⚠️ الالتزامات والمشتريات أكبر من الدخل المتوقع." : "✓ الميزانية داخل الدخل المتوقع حسب البيانات المسجلة."}</p>
        </section>
        <div className="actions">
          <button onClick={() => setMonth(nextMonth(month, -1))}>← الشهر السابق</button>
          <button onClick={() => setMonth(nextMonth(month))}>الشهر التالي →</button>
        </div>
        <p className="muted small">
          تُحسب البنود المتكررة من المخطط تلقائيًا حتى قبل الضغط على ترحيل الشهر.
          الأقساط الموجودة بالفعل في «الالتزامات» محسوبة في «ديون وأقساط مجدولة»؛
          ما تسجّلهاش مرة ثانية في الكريدت هنا عشان ما تتكررش.
        </p>
        {plans.error && <ErrorMessage>{plans.error}</ErrorMessage>}
        {schedules.error && <ErrorMessage>{schedules.error}</ErrorMessage>}
        {error && <ErrorMessage>{error}</ErrorMessage>}
      </section>
      <section className="panel">
        <h2>💳 إدارة الكريدت من غير ربط بنكي</h2>
        <p className="muted small">
          اختار البطاقة واضبط الحد والمتاح من البنك مرة واحدة، وبعدها سجل العمليات.
          الأرقام هنا تقديرية حسب إدخالك وليست رصيدًا مؤكدًا من البنك.
        </p>
        {!cards.length ? <p>اعمل حساب «بطاقة ائتمان» من تبويب الحسابات الأول.</p> : (
          <>
            <label>البطاقة
              <select value={cardId} onChange={e => setCardId(e.target.value)}>
                {cards.map(card => <option key={card.id} value={card.id}>{card.name}</option>)}
              </select>
            </label>
            {selected && <form key={selected.id} onSubmit={e => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                const limitMinor = amount(f.get("limit"));
                const openingAvailableMinor = parseMoney(String(f.get("available") || "0"));
                const statementDay = Number(f.get("statementDay"));
                const dueDay = Number(f.get("dueDay"));
                const dueMonthOffset = Number(f.get("dueMonthOffset"));
                if (openingAvailableMinor > limitMinor || statementDay < 1 || statementDay > 28
                  || dueDay < 1 || dueDay > 28 || ![0,1,2].includes(dueMonthOffset))
                  throw new Error("راجع الحد والمتاح وأيام كشف الحساب.");
                updateCard({ ...selected, limitMinor, openingAvailableMinor, statementDay, dueDay, dueMonthOffset });
                setError("");
              } catch (err) { setError(err instanceof Error ? err.message : "راجع إعدادات البطاقة."); }
            }}>
              <div className="account-grid">
                <article className="panel account"><span>الحد الائتماني</span><h3>{money(selected.limitMinor)}</h3></article>
                <article className="panel account"><span>المتاح التقديري الآن</span><h3>{money(cardAvailable(selected, prefs.operations))}</h3></article>
              </div>
              <label>الحد الائتماني · ج.م
                <input name="limit" inputMode="decimal" defaultValue={selected.limitMinor / 100} required />
              </label>
              <label>المتاح وقت بداية تسجيل العمليات · ج.م
                <input name="available" inputMode="decimal" defaultValue={selected.openingAvailableMinor / 100} required />
              </label>
              <label>يوم قفل كشف الحساب (1–28)
                <input type="number" name="statementDay" min="1" max="28" defaultValue={selected.statementDay} required />
              </label>
              <label>يوم السداد (1–28)
                <input type="number" name="dueDay" min="1" max="28" defaultValue={selected.dueDay} required />
              </label>
              <label>الاستحقاق بعد قفل الكشف بكام شهر؟
                <select name="dueMonthOffset" defaultValue={selected.dueMonthOffset}>
                  <option value="0">نفس الشهر</option>
                  <option value="1">الشهر التالي</option>
                  <option value="2">بعد شهرين</option>
                </select>
              </label>
              <button>حفظ إعدادات البطاقة</button>
            </form>}
            <details>
              <summary>＋ تسجيل شراء / سحب / تقسيط / سداد كريدت</summary>
              <form onSubmit={addOperation}>
                <label>العملية
                  <select name="type">
                    <option value="purchase">🛍️ شراء عادي</option>
                    <option value="installment">⌚ شراء بالتقسيط</option>
                    <option value="cash_advance">🏧 سحب نقدي</option>
                    <option value="repayment">💸 سداد للبطاقة (تحديث المتاح فقط)</option>
                  </select>
                </label>
                <label>الوصف<input name="title" required maxLength={100} /></label>
                <label>المبلغ · ج.م<input name="amount" inputMode="decimal" required /></label>
                <label>تاريخ العملية<input name="date" type="date" defaultValue={cairoDate()} required /></label>
                <label>عدد الأقساط (للشراء بالتقسيط فقط)
                  <input name="periods" type="number" min="1" max="120" defaultValue="6" />
                </label>
                <label>شهر أول قسط أو شهر استحقاق السحب (اختياري)
                  <input name="firstDueMonth" type="month" />
                </label>
                <button className="primary">حفظ العملية</button>
              </form>
            </details>
            {selected && prefs.operations.filter(op => op.cardId === selected.id).slice().reverse().map(op =>
              <article key={op.id} className="plan-row">
                <h3>{op.title}</h3>
                <p>{op.date} · {op.type === "installment" ? "تقسيط " + op.periods + " شهور"
                  : op.type === "purchase" ? "شراء عادي" : op.type === "cash_advance" ? "سحب نقدي" : "سداد"}</p>
                <p>{money(op.amountMinor)} · مستحق {month}: {money(operationDueInMonth(op, selected, month))}</p>
                <button onClick={() => {
                  if (window.confirm("حذف العملية من التوقعات؟ لا يحذف أي معاملات من دفتر الحسابات.")) {
                    setPrefs(p => ({ ...p, operations: p.operations.filter(x => x.id !== op.id) }));
                  }
                }}>حذف العملية من التوقعات</button>
              </article>
            )}
          </>
        )}
        <p className="muted small">
          ⚠️ الشراء العادي يعتمد على يوم قفل الكشف وشهر الاستحقاق المدخلين.
          السحب النقدي قد تبدأ عليه فوائد ورسوم فورًا؛ تاريخ استحقاقه والرسوم لا يمكن استنتاجهما من 55 يوم.
          سجّل رسوم البنك كمبلغ مستقل عند معرفتها. السداد هنا يحدّث المتاح فقط ولا يوزّع سداد كشوف سابقة.
        </p>
        <p className="muted small">
          بيانات الإعدادات وعمليات التوقعات الجديدة محفوظة على المتصفح الحالي فقط؛
          ليست مزامنة مع Supabase ولا تُنشئ قيودًا مالية حقيقية. احتفظ بنسخة منها قبل مسح بيانات المتصفح.
        </p>
      </section>
    </>
  );
}
