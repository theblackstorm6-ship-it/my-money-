import type { Account, Transaction } from "../../types";
import { money } from "../../lib/financial/money";
import { Empty } from "../../components/ui/State";
const names: Record<string, string> = {
  income: "دخل",
  expense: "مصروف",
  transfer: "تحويل",
  opening: "رصيد افتتاحي",
  principal: "أصل دين / سداد",
  purchase_credit: "شراء بالتقسيط",
  association: "جمعية",
  obligation_opening: "رصيد التزام سابق",
  reversal: "قيد عكسي",
  card_refund: "استرداد بطاقة",
  balance_adjustment: "تسوية رصيد",
};
export function TransactionHistory({
  accounts,
  transactions,
  onEdit,
  onCancel,
  reversedIds = [],
  linkedIds = [],
}: {
  accounts: Account[];
  transactions: Transaction[];
  reversedIds?: string[];
  linkedIds?: string[];
  onEdit?: (t: Transaction) => void;
  onCancel?: (t: Transaction) => void;
}) {
  return (
    <section className="panel">
      <div className="section-head">
        <h2>آخر المعاملات</h2>
        <span className="muted small">آخر ١٠٠ معاملة</span>
      </div>
      {transactions.length ? (
        transactions.map((t) => (
          <article className="transaction" key={t.id}>
            <div className={"transaction-icon " + t.kind}>
              {t.kind === "income" ? "↙" : t.kind === "expense" ? "↗" : "⇄"}
            </div>
            <div className="grow">
              <strong>
                {t.description || names[t.kind]}
                {reversedIds.includes(t.id) ? " · معكوس" : ""}
              </strong>
              <p className="muted small">
                {names[t.kind]}
                {t.source_id
                  ? " · " +
                    (accounts.find((a) => a.id === t.source_id)?.name ?? "")
                  : ""}
                {t.destination_id
                  ? " ← " +
                    (accounts.find((a) => a.id === t.destination_id)?.name ??
                      "")
                  : ""}{" "}
                ·{" "}
                {new Intl.DateTimeFormat("ar-EG", {
                  dateStyle: "medium",
                  timeZone: "Africa/Cairo",
                }).format(new Date(t.created_at))}
              </p>
              {onEdit &&
                !reversedIds.includes(t.id) &&
                !linkedIds.includes(t.id) &&
                ["income", "expense", "transfer"].includes(t.kind) && (
                  <div className="row-actions">
                    <button onClick={() => onEdit(t)}>
                      تعديل القيد المستقل
                    </button>
                    <button
                      className="quiet danger"
                      onClick={() => onCancel?.(t)}
                    >
                      حذف بقيد عكسي
                    </button>
                    <button
                      className="quiet danger"
                      onClick={() => onCancel?.(t)}
                    >
                      إلغاء القيد المستقل
                    </button>
                  </div>
                )}
            </div>
            <b className={t.kind === "income" ? "positive" : ""}>
              {money(Number(t.amount_minor))}
            </b>
          </article>
        ))
      ) : (
        <Empty>ستظهر معاملاتك هنا بعد تسجيل أول معاملة.</Empty>
      )}
    </section>
  );
}
