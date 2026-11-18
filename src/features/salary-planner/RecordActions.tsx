import { useState } from "react";
import { useCommand } from "../../hooks/useRows";
import { supabase } from "../../lib/supabase/client";
import { ErrorMessage } from "../../components/ui/State";
import type { BudgetItem, SmartIntent, PaidRow } from "./model";
import { displayMoney as M } from "./model";
export function ManagementActions({
  onEdit,
  onDelete,
  onCancel,
  onStop,
  busy = false,
  cancelLabel = "إلغاء",
  stopLabel = "إيقاف المستقبل",
}: {
  onEdit: () => void;
  onDelete: () => void;
  onCancel: () => void;
  onStop?: () => void;
  busy?: boolean;
  cancelLabel?: string;
  stopLabel?: string;
}) {
  return (
    <div className="row-actions">
      <button className="quiet" disabled={busy} onClick={onEdit}>
        تعديل
      </button>
      <button className="quiet danger" disabled={busy} onClick={onDelete}>
        حذف
      </button>
      <button className="quiet danger" disabled={busy} onClick={onCancel}>
        {cancelLabel}
      </button>
      {onStop && (
        <button className="quiet danger" disabled={busy} onClick={onStop}>
          {stopLabel}
        </button>
      )}
    </div>
  );
}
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
  const act = (action: string, text: string) => {
    if (window.confirm(text))
      void command.run(action, {
        series_id: item.series_id,
        month: month + "-01",
      });
  };
  return (
    <>
      <ManagementActions
        busy={command.busy}
        onEdit={() => onAdd({ type: "item_edit", item })}
        onDelete={() =>
          act(
            "item_remove",
            "حذف البند الذي أُنشئ بالخطأ من كل الأشهر؟ لا تُحذف القيود المؤكدة. إن وُجدت، استخدم الإيقاف أو تصحيح المدفوعات.",
          )
        }
        onCancel={() =>
          act(
            "item_cancel_occurrence",
            "إلغاء المتبقي غير المدفوع في " +
              month +
              " فقط؟ المدفوعات المؤكدة تبقى محفوظة ولا تتوقف الأشهر الأخرى.",
          )
        }
        cancelLabel="إلغاء هذا الشهر"
        onStop={
          item.recurring
            ? () =>
                act(
                  "item_stop",
                  "إيقاف جميع المبالغ غير المؤكدة من " +
                    month +
                    " فصاعداً؟ لن تتغير المدفوعات السابقة أو الدخل المسجل بشكل منفصل.",
                )
            : undefined
        }
        stopLabel="إيقاف من هذا الشهر"
      />
      {item.cancelled && (
        <button
          disabled={command.busy}
          onClick={() =>
            act(
              "item_restore_occurrence",
              "إعادة تفعيل هذا الشهر فقط؟ تبقى بقية السلسلة على حالها.",
            )
          }
        >
          إعادة هذا الشهر فقط
        </button>
      )}
      {item.stopped_from && (
        <button
          disabled={command.busy}
          onClick={() =>
            act(
              "item_undo_stop",
              "التراجع عن إيقاف السلسلة وإعادة جميع الأشهر المتوقفة؟ الإلغاءات الخاصة بشهر واحد تبقى كما هي.",
            )
          }
        >
          التراجع عن إيقاف السلسلة
        </button>
      )}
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
  const [error, setError] = useState("");
  async function edit(p: PaidRow) {
    if (!p.card_event_id) return onAdd({ type: "payment_edit", payment: p });
    const r = await supabase!
      .from("credit_events")
      .select("*")
      .eq("id", p.card_event_id)
      .single();
    if (r.error) setError("تعذر تحميل أصل الشراء. أعد المحاولة.");
    else onAdd({ type: "credit_correct", event: r.data });
  }
  return (
    <>
      {error && <ErrorMessage>{error}</ErrorMessage>}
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
            <ManagementActions
              onEdit={() => void edit(p)}
              onDelete={() => onReverse(p)}
              onCancel={() => onReverse(p)}
              cancelLabel="عكس الدفع"
            />
            <small>
              حذف أو إلغاء تأكيد محفوظ ينشئ عكساً أو تصحيحاً؛ لا يمحو التاريخ.
            </small>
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
