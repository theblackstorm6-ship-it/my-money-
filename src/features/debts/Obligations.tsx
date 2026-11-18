import { useState } from "react";
import { useRows, useCommand } from "../../hooks/useRows";
import type { Account } from "../../types";
import { money, parseMoney } from "../../lib/financial/money";
import { cairoDate } from "../../lib/financial/dates";
import { Empty, ErrorMessage } from "../../components/ui/State";
export type Obligation = {
  id: string;
  title: string;
  kind: string;
  outstanding_minor: string;
  balance_minor: string;
  amount_minor: number;
  periods: number;
  cancelled_at?: string | null;
};
export type Schedule = {
  id: string;
  title: string;
  kind: string;
  obligation_id: string;
  due_date: string;
  direction: string;
  amount_minor: number;
  paid_minor: string;
  remaining_minor: string;
};
export type Statement = {
  id: string;
  account_id: string;
  start_date: string;
  end_date: string;
  due_date: string;
  closing_minor: string;
  remaining_minor: string;
};
const kindNames: Record<string, string> = {
  debt: "دين عليّ",
  receivable: "مستحق لي",
  installment: "تقسيط",
  association: "جمعية",
};
export function Obligations({
  accounts,
  onRefresh,
}: {
  accounts: Account[];
  onRefresh: () => Promise<void>;
}) {
  const o = useRows<Obligation>("obligation_balances"),
    s = useRows<Schedule>("schedule_balances"),
    c = useRows<Statement>("statement_balances");
  const command = useCommand("obligation_command", async () => {
    await Promise.all([o.reload(), s.reload(), c.reload(), onRefresh()]);
  });
  const [error, setError] = useState(""),
    [selected, setSelected] = useState(""),
    [createKind, setCreateKind] = useState("debt"),
    [existingBalance, setExistingBalance] = useState(false);
  const cash = accounts.filter((a) => a.kind !== "credit_card"),
    cards = accounts.filter((a) => a.kind === "credit_card");
  const accountSelect = (
    name: string,
    label: string,
    list = cash,
    required = true,
  ) => (
    <label>
      {label}
      <select name={name} required={required}>
        {list.map((a) => (
          <option value={a.id} key={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
  async function submit(e: React.FormEvent<HTMLFormElement>, action: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      setError("");
      const data: Record<string, unknown> = Object.fromEntries(f.entries());
      if (f.has("amount")) {
        data.amount_minor = parseMoney(String(f.get("amount")));
        delete data.amount;
      }
      if (action === "create") {
        data.existing = f.get("existing") === "on";
        data.periods = Number(f.get("periods"));
        data.payout_period = f.get("payout_period")
          ? Number(f.get("payout_period"))
          : null;
      }
      if (await command.run(action, data)) {
        form.reset();
        if (action === "create") {
          setCreateKind("debt");
          setExistingBalance(false);
        }
      }
    } catch {
      setError("تحقق من المبلغ والبيانات.");
    }
  }
  return (
    <section className="panel">
      <h2>الديون والأقساط والجمعيات والبطاقات</h2>
      <p className="muted small">
        أصل الدين وسداده ليسا مصروفاً أو دخلاً. شراء التقسيط يسجل مصروفاً مرة واحدة
        عند الإنشاء؛ السداد يخفض الالتزام. مساهمات الجمعية وقبضها حركات أصل
        مالي، وليست دخلاً أو مصروفاً.
      </p>
      {[error, command.error, o.error, s.error, c.error]
        .filter(Boolean)
        .map((v, i) => (
          <ErrorMessage key={i}>{v}</ErrorMessage>
        ))}
      {o.loading ? (
        <p role="status">جارٍ تحميل الالتزامات…</p>
      ) : !o.rows.filter((x) => !x.cancelled_at).length ? (
        <Empty>لا توجد التزامات مسجلة.</Empty>
      ) : (
        o.rows
          .filter((x) => !x.cancelled_at)
          .map((item) => (
            <article key={item.id} className="plan-row">
              <button
                onClick={() => setSelected(selected === item.id ? "" : item.id)}
              >
                {item.title} · {kindNames[item.kind]}
              </button>
              <p>
                {item.kind === "association"
                  ? "صافي مركز الجمعية"
                  : "الأصل المتبقي"}
                :{" "}
                {money(
                  BigInt(
                    item.kind === "association"
                      ? item.balance_minor
                      : item.outstanding_minor,
                  ),
                )}
              </p>
              {selected === item.id &&
                s.rows
                  .filter((x) => x.obligation_id === item.id)
                  .sort((a, b) => a.due_date.localeCompare(b.due_date))
                  .map((schedule) => (
                    <div className="panel" key={schedule.id}>
                      <p>
                        {schedule.direction === "pay" ? "دفع" : "قبض"} ·{" "}
                        {schedule.due_date} · متبقٍ{" "}
                        {money(BigInt(schedule.remaining_minor))}
                        {schedule.due_date < cairoDate() &&
                        BigInt(schedule.remaining_minor) > 0n
                          ? " · متأخر"
                          : ""}
                      </p>
                      {BigInt(schedule.remaining_minor) > 0n && (
                        <form onSubmit={(e) => void submit(e, "settle")}>
                          <input
                            type="hidden"
                            name="schedule_id"
                            value={schedule.id}
                          />
                          <label>
                            المبلغ
                            <input name="amount" inputMode="decimal" required />
                          </label>
                          {accountSelect("account_id", "حساب الدفع / القبض")}
                          <button disabled={command.busy || !navigator.onLine}>
                            تسجيل سداد / تحصيل
                          </button>
                        </form>
                      )}
                    </div>
                  ))}
            </article>
          ))
      )}
      <details>
        <summary>إضافة دين / مستحق / تقسيط / جمعية</summary>
        <form
          aria-label="إضافة التزام"
          onSubmit={(e) => void submit(e, "create")}
        >
          <label>
            العنوان
            <input name="title" maxLength={80} required />
          </label>
          <label>
            نوع الالتزام
            <select
              name="kind"
              value={createKind}
              onChange={(e) => setCreateKind(e.target.value)}
            >
              <option value="debt">دين عليّ</option>
              <option value="receivable">مستحق لي</option>
              <option value="installment">شراء بالتقسيط</option>
              <option value="association">جمعية</option>
            </select>
          </label>
          <label>
            إجمالي الأصل / إجمالي مساهمات الجمعية
            <input name="amount" inputMode="decimal" required />
          </label>
          <label>
            عدد الدفعات الشهرية
            <input
              name="periods"
              type="number"
              min="1"
              max="360"
              defaultValue="1"
              required
            />
          </label>
          <label>
            تاريخ أول دفعة
            <input
              name="start_date"
              type="date"
              defaultValue={cairoDate()}
              required
            />
          </label>
          <label>
            ترتيب قبض الجمعية فقط
            <input
              name="payout_period"
              type="number"
              min="1"
              max="360"
              required={createKind === "association"}
            />
          </label>
          {accountSelect(
            "account_id",
            "الحساب النقدي للقرض الجديد",
            cash,
            !existingBalance && ["debt", "receivable"].includes(createKind),
          )}
          <label>
            رصيد سابق موجود (لا يسجل مصروفاً أو تدفقاً نقدياً جديداً)
            <input
              type="checkbox"
              name="existing"
              checked={existingBalance}
              onChange={(e) => setExistingBalance(e.target.checked)}
            />
          </label>
          <button
            className="primary"
            disabled={command.busy || !navigator.onLine}
          >
            حفظ الالتزام وجدوله
          </button>
        </form>
      </details>
      {cards.map((card) => (
        <section key={card.id} className="panel">
          <h3>{card.name}</h3>
          <p>
            {card.balance_minor > 0n
              ? "رصيد دائن للبطاقة: "
              : "مستحق البطاقة: "}
            {money(
              card.balance_minor > 0n
                ? card.balance_minor
                : -card.balance_minor,
            )}
          </p>
          <p className="small muted">
            سجل مشتريات ورسوم البطاقة كمصروف من حساب البطاقة في نموذج المعاملة.
            السداد تحويل من حساب نقدي فقط.
          </p>
          <form onSubmit={(e) => void submit(e, "repay_card")}>
            <input type="hidden" name="card_id" value={card.id} />
            <label>
              مبلغ سداد البطاقة
              <input name="amount" inputMode="decimal" required />
            </label>
            {accountSelect("account_id", "من حساب نقدي")}
            <button disabled={command.busy || !navigator.onLine}>
              سداد البطاقة
            </button>
          </form>
          <details>
            <summary>إغلاق كشف حساب من دفتر الأستاذ</summary>
            <form onSubmit={(e) => void submit(e, "statement")}>
              <input type="hidden" name="card_id" value={card.id} />
              <label>
                بداية الدورة
                <input name="start_date" type="date" required />
              </label>
              <label>
                نهاية الدورة
                <input name="end_date" type="date" max={cairoDate()} required />
              </label>
              <label>
                تاريخ سداد الكشف
                <input name="due_date" type="date" required />
              </label>
              <button disabled={command.busy || !navigator.onLine}>
                حفظ الكشف
              </button>
            </form>
          </details>
          {c.rows
            .filter((st) => st.account_id === card.id)
            .sort((a, b) => b.end_date.localeCompare(a.end_date))
            .map((st) => (
              <p key={st.id}>
                كشف {st.end_date} · إغلاق {money(BigInt(st.closing_minor))} ·
                متبقٍ بعد السداد {money(BigInt(st.remaining_minor))} · استحقاق{" "}
                {st.due_date}
              </p>
            ))}
        </section>
      ))}
    </section>
  );
}
