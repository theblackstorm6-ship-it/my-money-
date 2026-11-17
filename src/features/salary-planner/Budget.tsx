import { useState } from "react";
import type { SalarySnapshot, SmartIntent, PaidRow } from "./model";
import { displayMoney as M, methodName } from "./model";
import { Empty } from "../../components/ui/State";
export function Budget({
  data,
  onAdd,
  onReverse,
  onMonth,
}: {
  data: SalarySnapshot;
  onAdd: (i: SmartIntent) => void;
  onReverse: (p: PaidRow) => void;
  onMonth: (m: string) => void;
}) {
  const [view, setView] = useState("required");
  const pending = data.items.filter(
    (i) => BigInt(i.remaining_minor) > 0n && !i.closed,
  );
  return (
    <>
      <div className="section-intro">
        <div>
          <h1>ميزانية الشهر</h1>
          <p>التوقعات تتولد تلقائياً. التعديلات لا تعيد كتابة الأشهر السابقة.</p>
        </div>
        <button onClick={() => onAdd({ type: "obligation" })}>＋ بند</button>
      </div>
      <div className="segmented" aria-label="عرض الميزانية">
        <button
          aria-pressed={view === "required"}
          onClick={() => setView("required")}
        >
          المطلوب دفعه <span>{pending.length}</span>
        </button>
        <button aria-pressed={view === "paid"} onClick={() => setView("paid")}>
          تم الدفع
        </button>
      </div>
      {view === "required" ? (
        <>
          {pending.length ? (
            pending.map((item) => (
              <article className="budget-tile" key={item.series_id}>
                <div className="item-emoji">{item.emoji}</div>
                <div className="grow">
                  <div className="section-head">
                    <h2>{item.title}</h2>
                    <strong>{M(item.amount_minor)}</strong>
                  </div>
                  <p>
                    {item.due_date} · {methodName(item.method)} ·{" "}
                    {item.recurring ? "متكرر" : "مرة واحدة"}
                  </p>
                  <div className="chips">
                    <span className="badge">
                      {item.kind === "income"
                        ? "دخل متوقع"
                        : item.essential && item.kind !== "optional"
                          ? "أساسي"
                          : "اختياري"}
                    </span>
                    {BigInt(item.settled_minor) > 0n && (
                      <span className="badge">
                        متبقٍ {M(item.remaining_minor)}
                      </span>
                    )}
                    {item.method !== "cash" && (
                      <span className="badge credit">
                        محتسب في دفعات البطاقة
                      </span>
                    )}
                  </div>
                  <div className="row-actions">
                    <button
                      className="primary small-button"
                      onClick={() => onAdd({ type: "pay", item })}
                    >
                      {item.kind === "income"
                        ? "تأكيد الاستلام"
                        : "تسجيل الدفع"}
                    </button>
                    <button
                      className="quiet"
                      onClick={() => onAdd({ type: "item_edit", item })}
                    >
                      تعديل
                    </button>
                  </div>
                </div>
              </article>
            ))
          ) : (
            <Empty>لا توجد بنود غير مسددة في هذا الشهر.</Empty>
          )}
          {data.legacy_schedules
            ?.filter(
              (s) => s.direction === "pay" && BigInt(s.remaining_minor) > 0n,
            )
            .map((s) => (
              <article className="budget-tile" key={s.id}>
                <div className="item-emoji">📅</div>
                <div className="grow">
                  <h2>{s.title}</h2>
                  <p>{s.due_date} · جدول قائم</p>
                  <strong>{M(s.remaining_minor)}</strong>
                  <button
                    onClick={() =>
                      onAdd({ type: "legacy_settle", schedule: s })
                    }
                  >
                    تسجيل سداد
                  </button>
                </div>
              </article>
            ))}
          {data.credit_dues
            .filter((d) => BigInt(d.remaining_minor) > 0n)
            .map((d, i) => (
              <article className="budget-tile" key={d.id ?? i}>
                <div className="item-emoji">💳</div>
                <div className="grow">
                  <h2>{d.title}</h2>
                  <p>
                    {d.due_date} · دفعة بطاقة{" "}
                    {d.source === "planned" ? "متوقعة" : ""}
                  </p>
                  <strong>{M(d.remaining_minor)}</strong>
                  {d.source === "planned" ? (
                    <button onClick={() => onMonth(d.plan_month!.slice(0, 7))}>
                      فتح بند الشراء المخطط
                    </button>
                  ) : (
                    <button
                      onClick={() =>
                        onAdd({ type: "credit_repay", accountId: d.card_id })
                      }
                    >
                      سداد بطاقة
                    </button>
                  )}
                </div>
              </article>
            ))}
        </>
      ) : (
        <section className="panel">
          <h2>سجل مدفوعات الشهر</h2>
          {data.payments.filter((p) => !p.reversed).length ? (
            data.payments
              .filter((p) => !p.reversed)
              .map((p) => (
                <div className="paid-line" key={p.source + p.id}>
                  <span className="paid-check">✓</span>
                  <div className="grow">
                    <strong>{p.title}</strong>
                    <p>{M(p.amount_minor)}</p>
                  </div>
                  <button className="quiet" onClick={() => onReverse(p)}>
                    عكس الدفع
                  </button>
                </div>
              ))
          ) : (
            <Empty>لم تُؤكد مدفوعات أو دخول لهذا الشهر بعد.</Empty>
          )}
          {data.payments.some((p) => p.reversed) && (
            <details>
              <summary>مدفوعات معكوسة محفوظة في السجل</summary>
              {data.payments
                .filter((p) => p.reversed)
                .map((p) => (
                  <p key={p.id}>
                    {p.title} · {M(p.amount_minor)} · معكوس
                  </p>
                ))}
            </details>
          )}
        </section>
      )}
      <p className="footnote">
        فائض هذا الشهر مستقل: {M(data.remaining_minor)}. المتأخرات تُعرض منفصلة
        في الرئيسية.
      </p>
    </>
  );
}
