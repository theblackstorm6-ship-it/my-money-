import { useState } from "react";
import type { Account } from "../../types";
import { useRows, useCommand } from "../../hooks/useRows";
import { money, parseMoney } from "../../lib/financial/money";
import { cairoDate, currentMonth } from "../../lib/financial/dates";
import { ErrorMessage, Empty } from "../../components/ui/State";
export type Plan = {
  id: string;
  title: string;
  month: string;
  due_date: string;
  kind: string;
  mode: string;
  amount_minor: number;
  priority: number;
  recurring: boolean;
  closed: boolean;
  paid_minor: string;
  reserved_minor: string;
  remaining_minor: string;
};
const modeNames: Record<string, string> = {
  direct: "مصروف مباشر",
  tracked: "مظروف متابع",
  funded: "مظروف ممول",
};
export function Planner({
  accounts,
  onRefresh,
}: {
  accounts: Account[];
  onRefresh: () => Promise<void>;
}) {
  const { rows, loading, error, reload } = useRows<Plan>("plan_balances");
  const [month, setMonth] = useState(currentMonth),
    [filter, setFilter] = useState("month");
  const command = useCommand("plan_command", async () => {
    await Promise.all([reload(), onRefresh()]);
  });
  const [localError, setLocalError] = useState("");
  const [createKind, setCreateKind] = useState("requirement"),
    [createMode, setCreateMode] = useState("direct");
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      setLocalError("");
      const ok = await command.run("create", {
        title: f.get("title"),
        month: month + "-01",
        due_date: f.get("due"),
        kind: f.get("kind"),
        mode: f.get("mode"),
        amount_minor: parseMoney(String(f.get("amount"))),
        priority: Number(f.get("priority")),
        recurring: f.get("recurring") === "on",
      });
      if (ok) form.reset();
    } catch {
      setLocalError("أدخل مبلغاً صحيحاً.");
    }
  };
  const visible = rows
    .filter(
      (p) =>
        !p.closed &&
        (filter === "overdue"
          ? p.due_date < cairoDate() && BigInt(p.remaining_minor) > 0n
          : p.month.slice(0, 7) === month),
    )
    .sort(
      (a, b) => a.priority - b.priority || a.due_date.localeCompare(b.due_date),
    );
  return (
    <>
      <section className="panel">
        <h2>المخطط الشهري والميزانيات</h2>
        <label>
          الشهر
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            required
          />
        </label>
        <div className="actions">
          <button onClick={() => setFilter("month")}>هذا الشهر</button>
          <button onClick={() => setFilter("overdue")}>كل المتأخرات</button>
          <button
            disabled={command.busy || !navigator.onLine}
            onClick={() =>
              void command.run("rollover", { month: month + "-01" })
            }
          >
            ترحيل الشهر السابق
          </button>
        </div>
        <p className="muted small">
          التمويل يحجز نقداً ولا يسجل مصروفاً. المصروف يُحتسب عند الدفع فقط.
          المتأخرات تبقى بتاريخها؛ ترحيل المظاريف لا يكرر المصروف.
        </p>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
        {localError && <ErrorMessage>{localError}</ErrorMessage>}
        {loading ? (
          <p role="status">جارٍ التحميل…</p>
        ) : !visible.length ? (
          <Empty>لا توجد بنود في هذا العرض.</Empty>
        ) : (
          visible.map((p) => (
            <article key={p.id} className="plan-row">
              <h3>{p.title}</h3>
              <p>
                {p.kind === "income" ? "دخل متوقع" : modeNames[p.mode]} · أولوية{" "}
                {p.priority} · {p.due_date}
                {p.due_date < cairoDate() && BigInt(p.remaining_minor) > 0n
                  ? " · متأخر"
                  : ""}
              </p>
              <p>
                مخطط {money(p.amount_minor)} · مدفوع{" "}
                {money(BigInt(p.paid_minor))} · متبقٍ{" "}
                {money(BigInt(p.remaining_minor))}
                {p.mode === "funded"
                  ? " · محجوز " + money(BigInt(p.reserved_minor))
                  : ""}
              </p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  try {
                    const action = String(f.get("action"));
                    await command.run(action, {
                      id: p.id,
                      amount_minor: parseMoney(String(f.get("amount"))),
                      account_id: f.get("account"),
                    });
                  } catch {
                    setLocalError("أدخل مبلغاً صحيحاً.");
                  }
                }}
              >
                <label>
                  العملية
                  <select name="action">
                    {p.kind === "income" ? (
                      <option value="receive">استلام دخل</option>
                    ) : (
                      <option value="spend">دفع جزئي / مصروف</option>
                    )}
                    {p.mode === "funded" && (
                      <>
                        <option value="fund">تمويل المظروف</option>
                        <option value="release">تحرير مبلغ محجوز</option>
                      </>
                    )}
                  </select>
                </label>
                <label>
                  المبلغ
                  <input name="amount" inputMode="decimal" required />
                </label>
                <label>
                  الحساب
                  <select name="account">
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button disabled={command.busy || !navigator.onLine}>
                  تأكيد العملية
                </button>
              </form>
              <button
                disabled={command.busy}
                onClick={() => void command.run("close", { id: p.id })}
              >
                إغلاق البند
              </button>
            </article>
          ))
        )}
      </section>
      <section className="panel">
        <h2>إضافة بند مخطط</h2>
        <form onSubmit={submit}>
          <label>
            العنوان
            <input name="title" required maxLength={120} />
          </label>
          <label>
            نوع البند
            <select
              name="kind"
              value={createKind}
              onChange={(e) => {
                setCreateKind(e.target.value);
                if (e.target.value === "income") setCreateMode("direct");
              }}
            >
              <option value="requirement">متطلب شهري</option>
              <option value="purchase">شراء مخطط</option>
              <option value="income">دخل متوقع (مباشر)</option>
            </select>
          </label>
          <label>
            طريقة المتابعة
            <select
              name="mode"
              value={createMode}
              onChange={(e) => setCreateMode(e.target.value)}
            >
              <option value="direct">مصروف مباشر</option>
              <option value="tracked" disabled={createKind === "income"}>
                مظروف متابع
              </option>
              <option value="funded" disabled={createKind === "income"}>
                مظروف ممول
              </option>
            </select>
          </label>
          <label>
            المبلغ المخطط
            <input name="amount" inputMode="decimal" required />
          </label>
          <label>
            تاريخ الاستحقاق
            <input
              name="due"
              type="date"
              defaultValue={month + "-01"}
              required
            />
          </label>
          <label>
            الأولوية
            <select name="priority">
              <option value="1">١ · ضروري</option>
              <option value="2">٢ · مهم</option>
              <option value="3">٣ · اختياري</option>
            </select>
          </label>
          <label>
            متكرر شهرياً
            <input name="recurring" type="checkbox" />
          </label>
          <button
            className="primary"
            disabled={command.busy || !navigator.onLine}
          >
            إضافة البند
          </button>
        </form>
      </section>
    </>
  );
}
