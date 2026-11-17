import type { SalarySnapshot, SmartIntent } from "../salary-planner/model";
import { displayMoney as M } from "../salary-planner/model";
export function SalaryForecast({
  data,
  onAdd,
  onBudget,
}: {
  data: SalarySnapshot;
  onAdd: (intent: SmartIntent) => void;
  onBudget: () => void;
}) {
  const baseSalary = data.items.find(
    (i) => i.kind === "income" && i.income_type === "salary",
  );
  const stats = [
    ["الدخل المتوقع بعد التأكيد", data.effective_income_minor, "↙", "income"],
    ["الالتزامات النقدية الأساسية", data.essential_minor, "▦", "essential"],
    ["دفعات البطاقات لهذا الشهر", data.card_commitment_minor, "▰", "credit"],
    ["مشتريات اختيارية معتمدة", data.optional_minor, "✦", "optional"],
  ];
  return (
    <>
      <section className="salary-hero">
        <div className="hero-top">
          <span>خطّط قبل ما تقبض</span>
          <span className="hero-pill">خطة مستقلة لكل شهر</span>
        </div>
        <p>هيتبقّى كام من الراتب؟</p>
        <h1 className={BigInt(data.remaining_minor) < 0n ? "negative" : ""}>
          {M(data.remaining_minor)}
        </h1>
        <div className="hero-safe">
          <span>متاح بعد هامش الأمان</span>
          <strong>{M(data.safe_minor)}</strong>
        </div>
        <button className="hero-link" onClick={() => onAdd({ type: "buffer" })}>
          هامش الأمان {M(data.buffer_minor)} <span>تعديل ←</span>
        </button>
      </section>
      <div className="salary-stats">
        {stats.map(([title, amount, icon, color]) => (
          <article key={title} className={"salary-stat " + color}>
            <span className="stat-icon">{icon}</span>
            <span>{title}</span>
            <strong>{M(amount)}</strong>
          </article>
        ))}
      </div>
      {BigInt(data.unconfigured_card_minor) > 0n && (
        <p role="alert" className="notice">
          هناك دين بطاقة بقيمة {M(data.unconfigured_card_minor)} لم تُضبط
          مواعيده. أكمل إعداد البطاقة قبل الاعتماد على المتاح الآمن.
        </p>
      )}
      <section className="panel income-note">
        <div className="section-head">
          <h2>الراتب والدخل</h2>
          <button
            className="quiet"
            onClick={() =>
              onAdd(
                baseSalary
                  ? { type: "item_edit", item: baseSalary }
                  : { type: "salary" },
              )
            }
          >
            ضبط الراتب
          </button>
        </div>
        <p className="muted">
          التقدير الأصلي {M(data.estimated_income_minor)} · التأكيد يستبدل
          التقدير بالمبلغ الفعلي، ولا يضيفه مرة ثانية.
        </p>
        {data.items
          .filter((i) => i.kind === "income")
          .map((i) => (
            <button
              className="income-line"
              key={i.series_id}
              onClick={() =>
                onAdd({
                  type: BigInt(i.remaining_minor) > 0n ? "pay" : "item_edit",
                  item: i,
                })
              }
            >
              <span>
                {i.emoji} {i.title}
              </span>
              <strong>{M(i.amount_minor)}</strong>
              <span className="badge">
                {BigInt(i.remaining_minor) > 0n ? "تأكيد الاستلام" : "مؤكد ✓"}
              </span>
            </button>
          ))}
        {!data.items.some((i) => i.kind === "income") && (
          <button
            className="primary"
            onClick={() =>
              onAdd(
                baseSalary
                  ? { type: "item_edit", item: baseSalary }
                  : { type: "salary" },
              )
            }
          >
            أضف راتبك المتوقع
          </button>
        )}
      </section>
      <section className="panel">
        <div className="section-head">
          <h2>دفعات الشهر</h2>
          <button className="quiet" onClick={onBudget}>
            عرض الميزانية ←
          </button>
        </div>
        <p className="muted">
          غير المسدد من البطاقات: {M(data.card_outstanding_minor)}. السداد
          الجزئي لا يغيّر إجمالي التزام الشهر أو يضاعف المصروف.
        </p>
        {data.credit_dues.slice(0, 4).map((d, i) => (
          <div className="due-line" key={d.id ?? i}>
            <span className="due-dot" />
            <div>
              <strong>{d.title}</strong>
              <small>
                {d.due_date} ·{" "}
                {d.source === "planned" ? "متوقع، لم يُؤكد الشراء" : "مسجل"}
              </small>
            </div>
            <b>{M(d.gross_minor)}</b>
          </div>
        ))}
        {!data.credit_dues.length && (
          <p className="muted">لا توجد دفعات بطاقات في هذا الشهر.</p>
        )}
      </section>
      <section className="panel overdue-panel">
        <div className="section-head">
          <h2>متأخرات منفصلة</h2>
          <span className="badge warm">{M(data.overdue_minor)}</span>
        </div>
        <p className="muted small">
          تظل مرتبطة بشهرها الأصلي. لا تُرحّل تلقائياً ولا تُخصم مرة أخرى من الراتب
          المختار.
        </p>
        {data.overdue.length ? (
          <details>
            <summary>{data.overdue.length} بند يحتاج متابعة</summary>
            {data.overdue.map((d, i) => (
              <div className="due-line" key={i}>
                <div>
                  <strong>{d.title}</strong>
                  <small>{d.due_date}</small>
                </div>
                <b>{M(d.remaining_minor)}</b>
              </div>
            ))}
          </details>
        ) : (
          <p className="positive">لا توجد متأخرات مسجلة ✓</p>
        )}
      </section>
    </>
  );
}
