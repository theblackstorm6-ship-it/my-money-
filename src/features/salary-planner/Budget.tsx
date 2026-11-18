import { useCommand } from "../../hooks/useRows";
import { ErrorMessage } from "../../components/ui/State";
import { ManagementActions, RecordActions, PaymentList } from "./RecordActions";
import { useState } from "react";
import type { SalarySnapshot, SmartIntent, PaidRow } from "./model";
import { displayMoney as M, methodName } from "./model";
import { Empty } from "../../components/ui/State";
export function Budget({
  data,
  onAdd,
  onReverse,
  onMonth,
  onDone,
  month,
}: {
  data: SalarySnapshot;
  onAdd: (i: SmartIntent) => void;
  onReverse: (p: PaidRow) => void;
  onMonth: (m: string) => void;
  onDone: () => Promise<void>;
  month: string;
}) {
  const command = useCommand("salary_command", onDone);
  const [view, setView] = useState("required");
  const allItems = data.items.filter((i) => i.kind !== "income");
  const pending = data.items.filter(
    (i) => i.kind !== "income" && BigInt(i.remaining_minor) > 0n && !i.closed,
  );
  return (
    <>
      {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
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
          {allItems.length ? (
            allItems.map((item) => (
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
                    {BigInt(item.remaining_minor) > 0n && !item.cancelled ? (
                      <button
                        className="primary small-button"
                        onClick={() => onAdd({ type: "pay", item })}
                      >
                        {item.kind === "income"
                          ? "تأكيد الاستلام"
                          : "تسجيل الدفع"}
                      </button>
                    ) : (
                      <span className="badge">
                        {item.cancelled
                          ? "متوقف / ملغى — المؤكد محفوظ"
                          : "تم الدفع"}
                      </span>
                    )}
                    <RecordActions
                      item={item}
                      month={month}
                      onAdd={onAdd}
                      onDone={onDone}
                    />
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
                  <ManagementActions
                    busy={command.busy}
                    onEdit={() => {
                      const contract = data.legacy_contracts?.find(
                        (c) => c.id === s.obligation_id,
                      );
                      if (contract)
                        onAdd({ type: "legacy_contract_edit", contract });
                    }}
                    onDelete={() => {
                      if (
                        window.confirm(
                          "حذف الجزء غير المدفوع كإلغاء/رد فعلي لأصل القسط؟ لا يُمحى دين مستحق بمجرد حذف جدوله.",
                        )
                      )
                        void command.run("legacy_due_cancel", {
                          schedule_id: s.id,
                        });
                    }}
                    onCancel={() => {
                      if (
                        window.confirm(
                          "إلغاء هذه الدفعة فقط كتخفيض فعلي للقسط؟ تبقى الدفعات الأخرى والمدفوعات السابقة محفوظة.",
                        )
                      )
                        void command.run("legacy_due_cancel", {
                          schedule_id: s.id,
                        });
                    }}
                    onStop={() => {
                      if (
                        window.confirm(
                          "إلغاء بقية القسط من الشهر المختار كتخفيض فعلي للمديونية؟ المدفوعات السابقة محفوظة.",
                        )
                      )
                        void command.run("legacy_contract_stop", {
                          id: s.obligation_id,
                          month: month + "-01",
                        });
                    }}
                    stopLabel="إيقاف المتبقي"
                  />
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
          <PaymentList
            payments={data.payments.filter((p) => !p.income)}
            onAdd={onAdd}
            onReverse={onReverse}
          />
        </section>
      )}
      <p className="footnote">
        فائض هذا الشهر مستقل: {M(data.remaining_minor)}. المتأخرات تُعرض منفصلة
        في الرئيسية.
      </p>
    </>
  );
}
