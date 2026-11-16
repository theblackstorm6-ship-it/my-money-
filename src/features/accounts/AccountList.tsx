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
            {a.kind === "cash" ? "◈" : a.kind === "bank" ? "▤" : "▰"}
          </span>
          <h2>{a.name}</h2>
          <span className="muted">
            {a.kind === "cash"
              ? "نقدي"
              : a.kind === "bank"
                ? "حساب بنكي"
                : a.balance_minor > 0n
                  ? "بطاقة ائتمان · رصيد دائن"
                  : "بطاقة ائتمان · المستحق"}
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
