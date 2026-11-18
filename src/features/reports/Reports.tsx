import { t as tr, locale } from "../../lib/i18n";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase/client";
import { money } from "../../lib/financial/money";
import { currentMonth } from "../../lib/financial/dates";
import { ErrorMessage, Empty } from "../../components/ui/State";
type Report = {
  balance_as_of: string;
  month: string;
  cash_minor: string;
  card_liability_minor: string;
  debt_minor: string;
  receivable_minor: string;
  association_net_minor: string;
  net_worth_minor: string;
  reserved_minor: string;
  unreserved_requirements_minor: string;
  due_principal_minor: string;
  safe_to_spend_minor: string | null;
  actual_income_minor: string;
  actual_expense_minor: string;
  actual_surplus_minor: string;
  expected_income_minor: string;
  expected_expense_minor: string;
  expected_surplus_minor: string;
  transaction_count: number;
  transactions: {
    id: string;
    kind: string;
    amount_minor: string;
    description: string;
    created_at: string;
  }[];
  daily: { date: string; income_minor: string; expense_minor: string }[];
  forecast: {
    month: string;
    incoming_minor: string;
    outgoing_minor: string;
    closing_cash_minor: string | null;
  }[];
};
export function Reports({
  compact = false,
  refreshToken = 0,
}: {
  compact?: boolean;
  refreshToken?: number;
}) {
  const [month, setMonth] = useState(currentMonth),
    [offset, setOffset] = useState(0),
    [report, setReport] = useState<Report | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void (async () => {
      try {
        if (!supabase) throw Error();
        const { data, error } = await supabase.rpc("finance_report", {
          p_month: month + "-01",
          p_horizon: 6,
          p_offset: offset,
        });
        if (error) throw Error();
        if (active) setReport(data as Report);
      } catch {
        if (active) {
          setReport(null);
          setError(tr("m149"));
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [month, offset, version, refreshToken]);
  if (loading)
    return (
      <p role="status" className="panel">
        {tr("m150")}
      </p>
    );
  if (error || !report)
    return (
      <section className="panel">
        <ErrorMessage>{error || tr("m151")}</ErrorMessage>
        <button onClick={() => setVersion((v) => v + 1)}>{tr("m152")}</button>
      </section>
    );
  const fields: [string, keyof Report][] = [
    [tr("m153"), "safe_to_spend_minor"],
    [tr("m154"), "net_worth_minor"],
    [tr("m155"), "debt_minor"],
    [tr("m156"), "card_liability_minor"],
    [tr("m157"), "receivable_minor"],
    [tr("m158"), "reserved_minor"],
    [tr("m159"), "association_net_minor"],
  ];
  const val = (key: keyof Report) =>
    report[key] == null ? tr("m160") : money(BigInt(String(report[key])));
  return (
    <section className="panel">
      <h2>{compact ? tr("m161") : tr("m162")}</h2>
      <p className="small muted">
        {tr("m163")} {report.balance_as_of}
        {tr("m164")}
      </p>
      <div className="metric-grid">
        {fields.map(([label, key]) => (
          <article key={key}>
            <span>{label}</span>
            <strong>{val(key)}</strong>
          </article>
        ))}
      </div>
      <details>
        <summary>{tr("m165")}</summary>
        <p>{tr("m166")}</p>
        <p>{tr("m167")}</p>
      </details>
      {!compact && (
        <>
          <label>
            {tr("m168")}
            <input
              type="month"
              required
              value={month}
              onChange={(e) => {
                if (/^\d{4}-\d{2}$/.test(e.target.value))
                  setMonth(e.target.value);
                setOffset(0);
              }}
            />
          </label>
          <button onClick={() => setVersion((v) => v + 1)}>{tr("m169")}</button>
          <div className="table-scroll">
            <table>
              <caption>
                {tr("m170")} {month}
              </caption>
              <thead>
                <tr>
                  <th>{tr("m171")}</th>
                  <th>{tr("m172")}</th>
                  <th>{tr("m173")}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{tr("m027")}</td>
                  <td>{val("expected_income_minor")}</td>
                  <td>{val("actual_income_minor")}</td>
                </tr>
                <tr>
                  <td>{tr("m174")}</td>
                  <td>{val("expected_expense_minor")}</td>
                  <td>{val("actual_expense_minor")}</td>
                </tr>
                <tr>
                  <td>{tr("m175")}</td>
                  <td>{val("expected_surplus_minor")}</td>
                  <td>{val("actual_surplus_minor")}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <h3>{tr("m176")}</h3>
          <p className="muted small">{tr("m177")}</p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{tr("m178")}</th>
                  <th>{tr("m179")}</th>
                  <th>{tr("m180")}</th>
                  <th>{tr("m181")}</th>
                </tr>
              </thead>
              <tbody>
                {report.forecast.map((f) => (
                  <tr key={f.month}>
                    <td>{f.month.slice(0, 7)}</td>
                    <td>{money(BigInt(f.incoming_minor))}</td>
                    <td>{money(BigInt(f.outgoing_minor))}</td>
                    <td>
                      {f.closing_cash_minor === null
                        ? tr("m160")
                        : money(BigInt(f.closing_cash_minor))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>{tr("m182")}</h3>
          {report.daily.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{tr("m183")}</th>
                    <th>{tr("m184")}</th>
                    <th>{tr("m185")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.daily.map((d) => (
                    <tr key={d.date}>
                      <td>{d.date}</td>
                      <td>{money(BigInt(d.income_minor))}</td>
                      <td>{money(BigInt(d.expense_minor))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>{tr("m186")}</Empty>
          )}
          <h3>
            {tr("m187")} {report.transaction_count}
          </h3>
          {report.transactions.map((t) => (
            <p key={t.id}>
              {t.description || t.kind} · {money(BigInt(t.amount_minor))} ·{" "}
              {new Intl.DateTimeFormat(locale(), {
                timeZone: "Africa/Cairo",
              }).format(new Date(t.created_at))}
            </p>
          ))}
          <div className="actions">
            <button
              disabled={offset === 0}
              onClick={() => setOffset((v) => Math.max(0, v - 100))}
            >
              {tr("m188")}
            </button>
            <button
              disabled={offset + 100 >= report.transaction_count}
              onClick={() => setOffset((v) => v + 100)}
            >
              {tr("m189")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
