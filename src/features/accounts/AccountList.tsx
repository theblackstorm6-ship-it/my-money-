import { ItemNotes } from "../../components/ui/ItemNotes";
import { Icon } from "../../components/ui/Icon";
import { t as tr } from "../../lib/i18n";
import type { Account } from "../../types";
import { money } from "../../lib/financial/money";
export function AccountList({
  accounts,
  online,
}: {
  accounts: Account[];
  online: boolean;
}) {
  return (
    <div className="account-grid">
      {accounts.map((a) => (
        <article className="panel account" key={a.id}>
          <span className="account-symbol">
            <Icon name={a.kind === "credit_card" ? "card" : a.kind} />
          </span>
          <h2>{a.name}</h2>
          <ItemNotes entity="account" id={a.id} />
          <span className="muted">
            {a.kind === "cash"
              ? tr("m033")
              : a.kind === "bank"
                ? tr("m034")
                : a.balance_minor > 0n
                  ? tr("m035")
                  : tr("m036")}
          </span>
          <h3>
            {online
              ? money(
                  a.kind === "credit_card" && a.balance_minor < 0n
                    ? -a.balance_minor
                    : a.balance_minor,
                )
              : "—"}
          </h3>
        </article>
      ))}
    </div>
  );
}
