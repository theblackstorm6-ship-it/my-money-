import { ItemNotes } from "../../components/ui/ItemNotes";
import { Icon } from "../../components/ui/Icon";
import { t as tr, locale } from "../../lib/i18n";
import type { Account, Transaction } from "../../types";
import { money } from "../../lib/financial/money";
import { Empty } from "../../components/ui/State";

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
  const names: Record<string, string> = {
    income: tr("m184"),
    expense: tr("m185"),
    transfer: tr("m557"),
    opening: tr("m563"),
    principal: tr("m564"),
    purchase_credit: tr("m059"),
    association: tr("m040"),
    obligation_opening: tr("m565"),
    reversal: tr("m566"),
    card_refund: tr("m567"),
    balance_adjustment: tr("m568"),
  };

  return (
    <section className="panel">
      <div className="section-head">
        <h2>{tr("m569")}</h2>
        <span className="muted small">{tr("m570")}</span>
      </div>
      {transactions.length ? (
        transactions.map((t) => (
          <article className="transaction" key={t.id}>
            <div className={"transaction-icon " + t.kind}>
              <Icon
                name={
                  t.kind === "income"
                    ? "income"
                    : t.kind === "expense"
                      ? "budget"
                      : "transfer"
                }
              />
            </div>
            <div className="grow">
              <strong>
                {t.description || names[t.kind]}
                {reversedIds.includes(t.id) ? tr("m571") : ""}
              </strong>
              <ItemNotes entity="transaction" id={t.id} />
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
                {new Intl.DateTimeFormat(locale(), {
                  dateStyle: "medium",
                  timeZone: "Africa/Cairo",
                }).format(new Date(t.created_at))}
              </p>
              {onEdit &&
                !reversedIds.includes(t.id) &&
                !linkedIds.includes(t.id) &&
                ["income", "expense", "transfer"].includes(t.kind) && (
                  <div className="row-actions">
                    <button onClick={() => onEdit(t)}>{tr("m572")}</button>
                    <button
                      className="quiet danger"
                      onClick={() => onCancel?.(t)}
                    >
                      {tr("m573")}
                    </button>
                    <button
                      className="quiet danger"
                      onClick={() => onCancel?.(t)}
                    >
                      {tr("m574")}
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
        <Empty>{tr("m575")}</Empty>
      )}
    </section>
  );
}
