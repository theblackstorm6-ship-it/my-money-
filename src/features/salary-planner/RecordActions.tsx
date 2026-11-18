import { useCommand } from "../../hooks/useRows";
import { ErrorMessage } from "../../components/ui/State";
import type { BudgetItem, SmartIntent, PaidRow } from "./model";
import { displayMoney as M } from "./model";
export function RecordActions({
  item,
  month,
  onAdd,
  onDone,
}: {
  item: BudgetItem;
  month: string;
  onAdd: (i: SmartIntent) => void;
  onDone: () => Promise<void>;
}) {
  const command = useCommand("salary_command", onDone);
  const remove = (forward: boolean) => {
    if (
      window.confirm(
        forward
          ? "إلغاء هذا البند من " +
              month +
              " فصاعداً؟ تبقى الأشهر السابقة وسجل المدفوعات محفوظة."
          : "حذف هذا البند من " +
              month +
              " فقط؟ إن كان مؤكداً يجب عكس الدفع أولاً.",
      )
    )
      void command.run(forward ? "item_cancel" : "item_delete", {
        series_id: item.series_id,
        month: month + "-01",
      });
  };
  return (
    <>
      <div className="row-actions">
        <button
          className="quiet"
          onClick={() => onAdd({ type: "item_edit", item })}
        >
          تعديل
        </button>
        <button
          className="quiet danger"
          disabled={command.busy}
          onClick={() => remove(false)}
        >
          حذف لهذا الشهر
        </button>
        {item.recurring && (
          <button
            className="quiet danger"
            disabled={command.busy}
            onClick={() => remove(true)}
          >
            إلغاء من هذا الشهر
          </button>
        )}
      </div>
      {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
    </>
  );
}
export function PaymentList({
  payments,
  onAdd,
  onReverse,
}: {
  payments: PaidRow[];
  onAdd: (i: SmartIntent) => void;
  onReverse: (p: PaidRow) => void;
}) {
  return (
    <>
      {!payments.some((p) => !p.reversed) && (
        <p>لا توجد تأكيدات مسجلة في هذا القسم.</p>
      )}
      {payments
        .filter((p) => !p.reversed)
        .map((p) => (
          <div className="paid-line" key={p.source + p.id}>
            <span className="paid-check">✓</span>
            <div className="grow">
              <strong>{p.title}</strong>
              <p>{M(p.amount_minor)}</p>
            </div>
            <div className="row-actions">
              {!p.card_event_id && (
                <button
                  className="quiet"
                  onClick={() => onAdd({ type: "payment_edit", payment: p })}
                >
                  تعديل التأكيد
                </button>
              )}
              <button className="quiet danger" onClick={() => onReverse(p)}>
                عكس الدفع
              </button>
            </div>
          </div>
        ))}
      {payments.some((p) => p.reversed) && (
        <details>
          <summary>سجل التأكيدات المعكوسة</summary>
          {payments
            .filter((p) => p.reversed)
            .map((p) => (
              <p key={p.id}>
                {p.title} · {M(p.amount_minor)} · معكوس
              </p>
            ))}
        </details>
      )}
    </>
  );
}
