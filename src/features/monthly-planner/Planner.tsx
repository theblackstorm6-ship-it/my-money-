import { t as tr, formatDate } from "../../lib/i18n";
import { useState } from "react";
import type { Account } from "../../types";
import { useRows, useCommand } from "../../hooks/useRows";
import { money, parseMoney } from "../../lib/financial/money";
import { cairoDate, currentMonth } from "../../lib/financial/dates";
import { ErrorMessage, Empty } from "../../components/ui/State";
export type Plan = {
  id: string;
  title: string;
  month: string;
  due_date: string;
  kind: string;
  mode: string;
  amount_minor: number;
  priority: number;
  recurring: boolean;
  closed: boolean;
  paid_minor: string;
  reserved_minor: string;
  remaining_minor: string;
};

export function Planner({
  accounts,
  onRefresh,
}: {
  accounts: Account[];
  onRefresh: () => Promise<void>;
}) {
  const modeNames: Record<string, string> = {
    direct: tr("m081"),
    tracked: tr("m082"),
    funded: tr("m083"),
  };

  const { rows, loading, error, reload } = useRows<Plan>("plan_balances");
  const [month, setMonth] = useState(currentMonth),
    [filter, setFilter] = useState("month");
  const command = useCommand("plan_command", async () => {
    await Promise.all([reload(), onRefresh()]);
  });
  const [localError, setLocalError] = useState("");
  const [createKind, setCreateKind] = useState("requirement"),
    [createMode, setCreateMode] = useState("direct");
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      setLocalError("");
      const ok = await command.run("create", {
        title: f.get("title"),
        month: month + "-01",
        due_date: f.get("due"),
        kind: f.get("kind"),
        mode: f.get("mode"),
        amount_minor: parseMoney(String(f.get("amount"))),
        priority: Number(f.get("priority")),
        recurring: f.get("recurring") === "on",
      });
      if (ok) form.reset();
    } catch {
      setLocalError(tr("m084"));
    }
  };
  const visible = rows
    .filter(
      (p) =>
        !p.closed &&
        (filter === "overdue"
          ? p.due_date < cairoDate() && BigInt(p.remaining_minor) > 0n
          : p.month.slice(0, 7) === month),
    )
    .sort(
      (a, b) => a.priority - b.priority || a.due_date.localeCompare(b.due_date),
    );
  return (
    <>
      <section className="panel">
        <h2>{tr("m085")}</h2>
        <label>
          {tr("m086")}
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            required
          />
        </label>
        <div className="actions">
          <button onClick={() => setFilter("month")}>{tr("m087")}</button>
          <button onClick={() => setFilter("overdue")}>{tr("m088")}</button>
          <button
            disabled={command.busy || !navigator.onLine}
            onClick={() =>
              void command.run("rollover", { month: month + "-01" })
            }
          >
            {tr("m089")}
          </button>
        </div>
        <p className="muted small">{tr("m090")}</p>
        {error && <ErrorMessage>{error}</ErrorMessage>}
        {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
        {localError && <ErrorMessage>{localError}</ErrorMessage>}
        {loading ? (
          <p role="status">{tr("m091")}</p>
        ) : !visible.length ? (
          <Empty>{tr("m092")}</Empty>
        ) : (
          visible.map((p) => (
            <article key={p.id} className="plan-row">
              <h3>{p.title}</h3>
              <p>
                {p.kind === "income" ? tr("m093") : modeNames[p.mode]}{" "}
                {tr("m094")} {p.priority} · {formatDate(p.due_date)}
                {p.due_date < cairoDate() && BigInt(p.remaining_minor) > 0n
                  ? tr("m051")
                  : ""}
              </p>
              <p>
                {tr("m095")} {money(p.amount_minor)} {tr("m096")}{" "}
                {money(BigInt(p.paid_minor))} {tr("m050")}{" "}
                {money(BigInt(p.remaining_minor))}
                {p.mode === "funded"
                  ? tr("m097") + money(BigInt(p.reserved_minor))
                  : ""}
              </p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  try {
                    const action = String(f.get("action"));
                    await command.run(action, {
                      id: p.id,
                      amount_minor: parseMoney(String(f.get("amount"))),
                      account_id: f.get("account"),
                    });
                  } catch {
                    setLocalError(tr("m084"));
                  }
                }}
              >
                <label>
                  {tr("m098")}
                  <select aria-label={tr("m098")} name="action">
                    {p.kind === "income" ? (
                      <option value="receive">{tr("m099")}</option>
                    ) : (
                      <option value="spend">{tr("m100")}</option>
                    )}
                    {p.mode === "funded" && (
                      <>
                        <option value="fund">{tr("m101")}</option>
                        <option value="release">{tr("m102")}</option>
                      </>
                    )}
                  </select>
                </label>
                <label>
                  {tr("m052")}
                  <input name="amount" inputMode="decimal" required />
                </label>
                <label>
                  {tr("m103")}
                  <select aria-label={tr("m103")} name="account">
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button disabled={command.busy || !navigator.onLine}>
                  {tr("m104")}
                </button>
              </form>
              <button
                disabled={command.busy}
                onClick={() => void command.run("close", { id: p.id })}
              >
                {tr("m105")}
              </button>
            </article>
          ))
        )}
      </section>
      <section className="panel">
        <h2>{tr("m106")}</h2>
        <form onSubmit={submit}>
          <label>
            {tr("m057")}
            <input name="title" required maxLength={120} />
          </label>
          <label>
            {tr("m107")}
            <select
              aria-label={tr("m107")}
              name="kind"
              value={createKind}
              onChange={(e) => {
                setCreateKind(e.target.value);
                if (e.target.value === "income") setCreateMode("direct");
              }}
            >
              <option value="requirement">{tr("m108")}</option>
              <option value="purchase">{tr("m109")}</option>
              <option value="income">{tr("m110")}</option>
            </select>
          </label>
          <label>
            {tr("m111")}
            <select
              aria-label={tr("m111")}
              name="mode"
              value={createMode}
              onChange={(e) => setCreateMode(e.target.value)}
            >
              <option value="direct">{tr("m081")}</option>
              <option value="tracked" disabled={createKind === "income"}>
                {tr("m082")}
              </option>
              <option value="funded" disabled={createKind === "income"}>
                {tr("m083")}
              </option>
            </select>
          </label>
          <label>
            {tr("m112")}
            <input name="amount" inputMode="decimal" required />
          </label>
          <label>
            {tr("m113")}
            <input
              name="due"
              type="date"
              defaultValue={month + "-01"}
              required
            />
          </label>
          <label>
            {tr("m114")}
            <select aria-label={tr("m114")} name="priority">
              <option value="1">{tr("m115")}</option>
              <option value="2">{tr("m116")}</option>
              <option value="3">{tr("m117")}</option>
            </select>
          </label>
          <label>
            {tr("m118")}
            <input name="recurring" type="checkbox" />
          </label>
          <button
            className="primary"
            disabled={command.busy || !navigator.onLine}
          >
            {tr("m119")}
          </button>
        </form>
      </section>
    </>
  );
}
