import type { SalarySnapshot, SmartIntent, PaidRow } from "./model";
import { displayMoney as M } from "./model";
import { RecordActions, PaymentList } from "./RecordActions";
const sourceName = (s: string) =>
  s === "legacy_plan"
    ? "بند سابق / مستورد"
    : s === "legacy_receivable"
      ? "جدول تحصيل مستحقات سابق"
      : "إدخال مخطط";
export function Income({
  data,
  month,
  onAdd,
  onDone,
  onReverse,
}: {
  data: SalarySnapshot;
  month: string;
  onAdd: (i: SmartIntent) => void;
  onDone: () => Promise<void>;
  onReverse: (p: PaidRow) => void;
}) {
  const items = data.items.filter((i) => i.kind === "income"),
    b = data.income_breakdown;
  const paid = data.payments.filter((p) => p.income === true);
  return (
    <>
      <div className="section-intro">
        <div>
          <h1>الدخل والراتب</h1>
          <p>كل مصدر ظاهر بشهره. التوقع منفصل عن المبلغ المستلم فعلياً.</p>
        </div>
        <button
          onClick={() =>
            onAdd({
              type: items.some((i) => i.income_type === "salary")
                ? "income"
                : "salary",
            })
          }
        >
          ＋ دخل
        </button>
      </div>
      <section className="panel income-breakdown">
        <h2>كيف حُسب الدخل المتوقع؟</h2>
        {b ? (
          <>
            <dl>
              {[
                ["الراتب الأساسي قبل تعديل الشهر", b.base_minor],
                ["تعديلات الراتب لهذا الشهر", b.adjustments_minor],
                ["مكافآت وحوافز", b.bonuses_minor],
                ["دخل إضافي، بما فيه المتكرر", b.additional_minor],
                ["تحصيلات مستحقات — ليست راتباً", b.collections_minor],
              ].map(([label, amount]) => (
                <div className="due-line" key={label}>
                  <dt>{label}</dt>
                  <dd>{M(amount)}</dd>
                </div>
              ))}
            </dl>
            <div className="due-line">
              <strong>إجمالي الدخل المتوقع · {month}</strong>
              <strong>{M(b.total_minor)}</strong>
            </div>
            <div className="due-line">
              <span>المعتمد بعد تأكيد الاستلام</span>
              <strong>{M(b.effective_total_minor)}</strong>
            </div>
            <h3>مصدر كل مبلغ</h3>
            {b.components.map((c, i) => (
              <div className="income-source" key={c.series_id ?? i}>
                <strong>
                  {c.title} · {M(c.expected_minor)}
                </strong>
                <p>
                  {sourceName(c.source)} · {c.month.slice(0, 7)} ·{" "}
                  {c.recurring ? "متكرر" : "لهذا الشهر"}
                </p>
                <p>المؤكد فعلياً: {M(c.confirmed_minor)}</p>
              </div>
            ))}
            {!b.components.length && (
              <p>لا توجد مصادر دخل متوقعة في هذا الشهر.</p>
            )}
          </>
        ) : (
          <p>يلزم تطبيق migration 007 لإظهار التفصيل الموثق من الخادم.</p>
        )}
      </section>
      <section className="panel">
        <h2>مصادر الدخل</h2>
        {items.map((item) => (
          <article className="budget-tile" key={item.series_id}>
            <div className="item-emoji">{item.emoji}</div>
            <div className="grow">
              <h3>{item.title}</h3>
              <strong>{M(item.amount_minor)}</strong>
              <p>
                {item.due_date} · {item.recurring ? "دخل متكرر" : "مرة واحدة"}
                {item.legacy_plan_id ? " · بند سابق / مستورد" : ""}
              </p>
              {BigInt(item.remaining_minor) > 0n && !item.cancelled ? (
                <button
                  className="primary small-button"
                  onClick={() => onAdd({ type: "pay", item })}
                >
                  تأكيد الاستلام
                </button>
              ) : (
                <span className="badge">
                  {item.cancelled
                    ? "متوقف — التأكيدات محفوظة"
                    : "تم تأكيد الاستلام"}
                </span>
              )}
              <RecordActions
                item={item}
                month={month}
                onAdd={onAdd}
                onDone={onDone}
              />
            </div>
          </article>
        ))}
        {!items.length && (
          <button onClick={() => onAdd({ type: "salary" })}>
            إضافة راتب أساسي
          </button>
        )}
      </section>
      <section className="panel">
        <h2>تأكيدات الاستلام وتصحيحها</h2>
        <p>
          تعديل مبلغ مؤكد ينشئ قيداً عكسياً ثم تأكيداً جديداً في عملية ذرية واحدة.
        </p>
        <PaymentList payments={paid} onAdd={onAdd} onReverse={onReverse} />
      </section>
      <section className="panel">
        <h2>سجل تغييرات الراتب والدخل</h2>
        <p>
          يشمل القيم السابقة والتعديلات الخاصة بالأشهر، دون حذف تاريخ الاستلام.
        </p>
        {data.income_history?.length ? (
          <details>
            <summary>عرض السجل ({data.income_history.length})</summary>
            {data.income_history.map((h, i) => (
              <div className="due-line" key={h.id ?? i}>
                <div>
                  <strong>{h.title}</strong>
                  <small>
                    {h.effective_from?.slice(0, 7)}
                    {h.effective_to
                      ? " ← " + h.effective_to.slice(0, 7)
                      : ""} ·{" "}
                    {h.history_type === "change_event"
                      ? h.action === "item_cancel"
                        ? "إلغاء من هذا الشهر"
                        : h.action === "item_delete"
                          ? "حذف لهذا الشهر"
                          : "عملية تعديل محفوظة"
                      : h.history_type === "override"
                        ? "تعديل شهر واحد"
                        : "قيمة أساسية / متكررة"}
                    {h.archived ? " · ملغى" : ""}
                  </small>
                </div>
                <b>{M(h.amount_minor ?? h.patch?.amount_minor)}</b>
              </div>
            ))}
          </details>
        ) : (
          <p>لا توجد تغييرات بعد.</p>
        )}
      </section>
    </>
  );
}
