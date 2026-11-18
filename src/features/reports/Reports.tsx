import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase/client";
import { money } from "../../lib/financial/money";
import { currentMonth } from "../../lib/financial/dates";
import { ErrorMessage, Empty } from "../../components/ui/State";
type Report = {
  balance_as_of: string;
  month: string;
  cash_minor: string;
  card_liability_minor: string;
  debt_minor: string;
  receivable_minor: string;
  association_net_minor: string;
  net_worth_minor: string;
  reserved_minor: string;
  unreserved_requirements_minor: string;
  due_principal_minor: string;
  safe_to_spend_minor: string | null;
  actual_income_minor: string;
  actual_expense_minor: string;
  actual_surplus_minor: string;
  expected_income_minor: string;
  expected_expense_minor: string;
  expected_surplus_minor: string;
  transaction_count: number;
  transactions: {
    id: string;
    kind: string;
    amount_minor: string;
    description: string;
    created_at: string;
  }[];
  daily: { date: string; income_minor: string; expense_minor: string }[];
  forecast: {
    month: string;
    incoming_minor: string;
    outgoing_minor: string;
    closing_cash_minor: string | null;
  }[];
};
export function Reports({
  compact = false,
  refreshToken = 0,
}: {
  compact?: boolean;
  refreshToken?: number;
}) {
  const [month, setMonth] = useState(currentMonth),
    [offset, setOffset] = useState(0),
    [report, setReport] = useState<Report | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        if (!supabase) throw Error();
        const { data, error } = await supabase.rpc("finance_report", {
          p_month: month + "-01",
          p_horizon: 6,
          p_offset: offset,
        });
        if (error) throw Error();
        if (active) setReport(data as Report);
      } catch {
        if (active) {
          setReport(null);
          setError("تعذر تحميل التقارير. تحقق من الاتصال وأحدث migration.");
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [month, offset, version, refreshToken]);
  if (loading)
    return (
      <p role="status" className="panel">
        جارٍ حساب المؤشرات…
      </p>
    );
  if (error || !report)
    return (
      <section className="panel">
        <ErrorMessage>{error || "لا توجد بيانات"}</ErrorMessage>
        <button onClick={() => setVersion((v) => v + 1)}>
          إعادة تحميل التقرير
        </button>
      </section>
    );
  const fields: [string, keyof Report][] = [
    ["المتاح من راتب الشهر بأمان", "safe_to_spend_minor"],
    ["صافي الثروة", "net_worth_minor"],
    ["ديون وأقساط مستحقة", "debt_minor"],
    ["بطاقات ائتمان", "card_liability_minor"],
    ["مستحقات لي", "receivable_minor"],
    ["مظاريف محجوزة", "reserved_minor"],
    ["مركز المساهمات القديمة", "association_net_minor"],
  ];
  const val = (key: keyof Report) =>
    report[key] == null
      ? "غير متاح قبل مراجعة البطاقات"
      : money(BigInt(String(report[key])));
  return (
    <section className="panel">
      <h2>{compact ? "نظرة مالية" : "التقارير والتوقعات"}</h2>
      <p className="small muted">
        الأرصدة الحالية بتاريخ {report.balance_as_of}. المؤشرات مشتقة من دفتر
        الأستاذ، والتوقعات تقديرية.
      </p>
      <div className="metric-grid">
        {fields.map(([label, key]) => (
          <article key={key}>
            <span>{label}</span>
            <strong>{val(key)}</strong>
          </article>
        ))}
      </div>
      <details>
        <summary>كيف يُحسب المتاح للصرف؟</summary>
        <p>
          المتاح من راتب الشهر = الدخل الفعلي والمتوقع غير المحصّل − الالتزامات
          النقدية − دفعات البطاقات − هامش الأمان. يستخدم نفس خطة الشهر في
          الرئيسية؛ الإلغاء والإيقاف يزيلان الجزء غير المؤكد فقط. أرصدة النقد
          وصافي الثروة والفعلي المحاسبي تبقى مشتقة من دفتر الأستاذ.
        </p>
        <p>
          دفعات البطاقات التزامات في خطة الراتب، وليست مصروفاً محاسبياً جديداً عند
          السداد. لذلك قد يختلف الالتزام المتوقع عن المصروف المحاسبي الفعلي.
        </p>
      </details>
      {!compact && (
        <>
          <label>
            شهر التقرير
            <input
              type="month"
              required
              value={month}
              onChange={(e) => {
                if (/^\d{4}-\d{2}$/.test(e.target.value))
                  setMonth(e.target.value);
                setOffset(0);
              }}
            />
          </label>
          <button onClick={() => setVersion((v) => v + 1)}>
            تحديث التقرير
          </button>
          <div className="table-scroll">
            <table>
              <caption>خطة الراتب مقابل الفعلي المحاسبي · {month}</caption>
              <thead>
                <tr>
                  <th>البند</th>
                  <th>المتوقع</th>
                  <th>الفعلي</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>الدخل</td>
                  <td>{val("expected_income_minor")}</td>
                  <td>{val("actual_income_minor")}</td>
                </tr>
                <tr>
                  <td>المصروف</td>
                  <td>{val("expected_expense_minor")}</td>
                  <td>{val("actual_expense_minor")}</td>
                </tr>
                <tr>
                  <td>الفائض / العجز المحاسبي</td>
                  <td>{val("expected_surplus_minor")}</td>
                  <td>{val("actual_surplus_minor")}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <h3>توقع التدفق النقدي · ستة أشهر</h3>
          <p className="muted small">
            يبدأ من النقد الفعلي ويضيف الدخل غير المحصل ويخصم الالتزامات غير
            المدفوعة وفق نفس خطة الأشهر، مع الاستحقاقات المتأخرة في أول شهر فقط.
            دفعات البطاقات موزعة على تواريخها؛ الإيقاف لا يغير ما دُفع بالفعل. لا
            يمثل ضماناً أو أرصدة مؤكدة.
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>شهر</th>
                  <th>داخل</th>
                  <th>خارج</th>
                  <th>نقد متوقع</th>
                </tr>
              </thead>
              <tbody>
                {report.forecast.map((f) => (
                  <tr key={f.month}>
                    <td>{f.month.slice(0, 7)}</td>
                    <td>{money(BigInt(f.incoming_minor))}</td>
                    <td>{money(BigInt(f.outgoing_minor))}</td>
                    <td>
                      {f.closing_cash_minor === null
                        ? "غير متاح قبل مراجعة البطاقات"
                        : money(BigInt(f.closing_cash_minor))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>تفاصيل الدخل والمصروف اليومية</h3>
          {report.daily.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>التاريخ</th>
                    <th>دخل</th>
                    <th>مصروف</th>
                  </tr>
                </thead>
                <tbody>
                  {report.daily.map((d) => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td>{money(BigInt(d.income_minor))}</td>
                      <td>{money(BigInt(d.expense_minor))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>لا توجد حركة دخل أو مصروف خلال هذا الشهر.</Empty>
          )}
          <h3>جميع معاملات الشهر · {report.transaction_count}</h3>
          {report.transactions.map((t) => (
            <p key={t.id}>
              {t.description || t.kind} · {money(BigInt(t.amount_minor))} ·{" "}
              {new Intl.DateTimeFormat("ar-EG", {
                timeZone: "Africa/Cairo",
              }).format(new Date(t.created_at))}
            </p>
          ))}
          <div className="actions">
            <button
              disabled={offset === 0}
              onClick={() => setOffset((v) => Math.max(0, v - 100))}
            >
              السابق
            </button>
            <button
              disabled={offset + 100 >= report.transaction_count}
              onClick={() => setOffset((v) => v + 100)}
            >
              التالي
            </button>
          </div>
        </>
      )}
    </section>
  );
}
