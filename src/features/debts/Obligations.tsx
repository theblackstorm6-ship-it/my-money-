import { ItemNotes, NotesField } from "../../components/ui/ItemNotes";
import { t as tr, formatDate } from "../../lib/i18n";
import { useState } from "react";
import { useRows, useCommand } from "../../hooks/useRows";
import type { Account } from "../../types";
import { money, parseMoney } from "../../lib/financial/money";
import { cairoDate } from "../../lib/financial/dates";
import { Empty, ErrorMessage } from "../../components/ui/State";
export type Obligation = {
  id: string;
  title: string;
  kind: string;
  outstanding_minor: string;
  balance_minor: string;
  amount_minor: number;
  periods: number;
  cancelled_at?: string | null;
};
export type Schedule = {
  id: string;
  title: string;
  kind: string;
  obligation_id: string;
  due_date: string;
  direction: string;
  amount_minor: number;
  paid_minor: string;
  remaining_minor: string;
};
export type Statement = {
  id: string;
  account_id: string;
  start_date: string;
  end_date: string;
  due_date: string;
  closing_minor: string;
  remaining_minor: string;
};

export function Obligations({
  accounts,
  onRefresh,
}: {
  accounts: Account[];
  onRefresh: () => Promise<void>;
}) {
  const kindNames: Record<string, string> = {
    debt: tr("m037"),
    receivable: tr("m038"),
    installment: tr("m039"),
    association: tr("m040"),
  };

  const o = useRows<Obligation>("obligation_balances"),
    s = useRows<Schedule>("schedule_balances"),
    c = useRows<Statement>("statement_balances");
  const command = useCommand("obligation_command", async () => {
    await Promise.all([o.reload(), s.reload(), c.reload(), onRefresh()]);
  });
  const [error, setError] = useState(""),
    [selected, setSelected] = useState(""),
    [createKind, setCreateKind] = useState("debt"),
    [existingBalance, setExistingBalance] = useState(false);
  const cash = accounts.filter((a) => a.kind !== "credit_card"),
    cards = accounts.filter((a) => a.kind === "credit_card");
  const accountSelect = (
    name: string,
    label: string,
    list = cash,
    required = true,
  ) => (
    <label>
      {label}
      <select aria-label={label} name={name} required={required}>
        {list.map((a) => (
          <option value={a.id} key={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
  async function submit(e: React.FormEvent<HTMLFormElement>, action: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      setError("");
      const data: Record<string, unknown> = Object.fromEntries(f.entries());
      if (f.has("amount")) {
        data.amount_minor = parseMoney(String(f.get("amount")));
        delete data.amount;
      }
      if (action === "create") {
        data.existing = f.get("existing") === "on";
        data.periods = Number(f.get("periods"));
        data.payout_period = f.get("payout_period")
          ? Number(f.get("payout_period"))
          : null;
      }
      if (await command.run(action, data)) {
        form.reset();
        if (action === "create") {
          setCreateKind("debt");
          setExistingBalance(false);
        }
      }
    } catch {
      setError(tr("m041"));
    }
  }
  return (
    <section className="panel">
      <h2>{tr("m042")}</h2>
      <p className="muted small">{tr("m043")}</p>
      {[error, command.error, o.error, s.error, c.error]
        .filter(Boolean)
        .map((v, i) => (
          <ErrorMessage key={i}>{v}</ErrorMessage>
        ))}
      {o.loading ? (
        <p role="status">{tr("m044")}</p>
      ) : !o.rows.filter((x) => !x.cancelled_at && x.kind !== "association")
          .length ? (
        <Empty>{tr("m045")}</Empty>
      ) : (
        o.rows
          .filter((x) => !x.cancelled_at && x.kind !== "association")
          .map((item) => (
            <article key={item.id} className="plan-row">
              <button
                onClick={() => setSelected(selected === item.id ? "" : item.id)}
              >
                {item.title} · {kindNames[item.kind]}
              </button>
              <ItemNotes entity="obligation" id={item.id} />
              <p>
                {item.kind === "association" ? tr("m046") : tr("m047")}:{" "}
                {money(
                  BigInt(
                    item.kind === "association"
                      ? item.balance_minor
                      : item.outstanding_minor,
                  ),
                )}
              </p>
              {selected === item.id &&
                s.rows
                  .filter((x) => x.obligation_id === item.id)
                  .sort((a, b) => a.due_date.localeCompare(b.due_date))
                  .map((schedule) => (
                    <div className="panel" key={schedule.id}>
                      <ItemNotes entity="schedule" id={schedule.id} />
                      <p>
                        {schedule.direction === "pay" ? tr("m048") : tr("m049")}{" "}
                        · {formatDate(schedule.due_date)} {tr("m050")}{" "}
                        {money(BigInt(schedule.remaining_minor))}
                        {schedule.due_date < cairoDate() &&
                        BigInt(schedule.remaining_minor) > 0n
                          ? tr("m051")
                          : ""}
                      </p>
                      {BigInt(schedule.remaining_minor) > 0n && (
                        <form onSubmit={(e) => void submit(e, "settle")}>
                          <input
                            type="hidden"
                            name="schedule_id"
                            value={schedule.id}
                          />
                          <label>
                            {tr("m052")}
                            <input name="amount" inputMode="decimal" required />
                          </label>
                          <label>
                            {tr("m381")}
                            <select
                              aria-label={tr("m381")}
                              name="payment_channel"
                            >
                              {(["cash", "debit", "bank"] as const).map((c) => (
                                <option key={c} value={c}>
                                  {tr(c)}
                                </option>
                              ))}
                            </select>
                          </label>
                          {accountSelect("account_id", tr("m053"))}
                          <button disabled={command.busy || !navigator.onLine}>
                            {tr("m054")}
                          </button>
                          <NotesField />
                        </form>
                      )}
                    </div>
                  ))}
            </article>
          ))
      )}
      <details>
        <summary>{tr("m055")}</summary>
        <form
          aria-label={tr("m056")}
          onSubmit={(e) => void submit(e, "create")}
        >
          <label>
            {tr("m057")}
            <input name="title" maxLength={80} required />
          </label>
          <label>
            {tr("m058")}
            <select
              aria-label={tr("m058")}
              name="kind"
              value={createKind}
              onChange={(e) => setCreateKind(e.target.value)}
            >
              <option value="debt">{tr("m037")}</option>
              <option value="receivable">{tr("m038")}</option>
              <option value="installment">{tr("m059")}</option>
            </select>
          </label>
          <label>
            {tr("m060")}
            <input name="amount" inputMode="decimal" required />
          </label>
          <label>
            {tr("m061")}
            <input
              name="periods"
              type="number"
              min="1"
              max="360"
              defaultValue="1"
              required
            />
          </label>
          <label>
            {tr("m062")}
            <input
              name="start_date"
              type="date"
              defaultValue={cairoDate()}
              required
            />
          </label>

          {accountSelect(
            "account_id",
            tr("m063"),
            cash,
            !existingBalance && ["debt", "receivable"].includes(createKind),
          )}
          <label>
            {tr("m064")}
            <input
              type="checkbox"
              name="existing"
              checked={existingBalance}
              onChange={(e) => setExistingBalance(e.target.checked)}
            />
          </label>
          <button
            className="primary"
            disabled={command.busy || !navigator.onLine}
          >
            {tr("m065")}
          </button>
          <NotesField />
        </form>
      </details>
      {cards.map((card) => (
        <section key={card.id} className="panel">
          <h3>{card.name}</h3>
          <p>
            {card.balance_minor > 0n ? tr("m066") : tr("m067")}
            {money(
              card.balance_minor > 0n
                ? card.balance_minor
                : -card.balance_minor,
            )}
          </p>
          <p className="small muted">{tr("m068")}</p>
          <form onSubmit={(e) => void submit(e, "repay_card")}>
            <input type="hidden" name="card_id" value={card.id} />
            <label>
              {tr("m069")}
              <input name="amount" inputMode="decimal" required />
            </label>
            {accountSelect("account_id", tr("m070"))}
            <button disabled={command.busy || !navigator.onLine}>
              {tr("m071")}
            </button>
            <NotesField />
          </form>
          <details>
            <summary>{tr("m072")}</summary>
            <form onSubmit={(e) => void submit(e, "statement")}>
              <input type="hidden" name="card_id" value={card.id} />
              <label>
                {tr("m073")}
                <input name="start_date" type="date" required />
              </label>
              <label>
                {tr("m074")}
                <input name="end_date" type="date" max={cairoDate()} required />
              </label>
              <label>
                {tr("m075")}
                <input name="due_date" type="date" required />
              </label>
              <button disabled={command.busy || !navigator.onLine}>
                {tr("m076")}
              </button>
              <NotesField />
            </form>
          </details>
          {c.rows
            .filter((st) => st.account_id === card.id)
            .sort((a, b) => b.end_date.localeCompare(a.end_date))
            .map((st) => (
              <div key={st.id}>
                <ItemNotes entity="statement" id={st.id} />
                <p>
                  {tr("m077")} {formatDate(st.end_date)} {tr("m078")}{" "}
                  {money(BigInt(st.closing_minor))} {tr("m079")}{" "}
                  {money(BigInt(st.remaining_minor))} {tr("m080")}{" "}
                  {formatDate(st.due_date)}
                </p>
              </div>
            ))}
        </section>
      ))}
    </section>
  );
}
