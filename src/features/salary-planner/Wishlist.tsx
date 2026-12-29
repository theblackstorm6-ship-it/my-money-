import { Disclosure } from "../../components/ui/Disclosure";
import { ItemNotes } from "../../components/ui/ItemNotes";
import { Icon } from "../../components/ui/Icon";
import { sortByRecorded } from "../../lib/financial/recorded-order";
import { t as tr, formatDate } from "../../lib/i18n";
import { useEffect, useState } from "react";
import { useRows, useCommand } from "../../hooks/useRows";
import { supabase } from "../../lib/supabase/client";
import { parseMoney } from "../../lib/financial/money";
import {
  displayMoney as M,
  methodName,
  type WishlistItem,
  type SalarySnapshot,
  type SmartIntent,
} from "./model";
import { Empty, ErrorMessage } from "../../components/ui/State";
export function Wishlist({
  month,
  data,
  revision,
  onAdd,
  onDone,
}: {
  month: string;
  data: SalarySnapshot;
  revision: number;
  onAdd: (i: SmartIntent) => void;
  onDone: () => Promise<void>;
}) {
  const list = useRows<WishlistItem>("salary_wishlist");
  const [scenario, setScenario] = useState<WishlistItem | null>(null),
    [result, setResult] = useState<SalarySnapshot | null>(null),
    [error, setError] = useState("");
  const [simMonth, setSimMonth] = useState(month),
    [amount, setAmount] = useState(""),
    [method, setMethod] = useState("cash"),
    [channel, setChannel] = useState("cash"),
    [periods, setPeriods] = useState(3),
    [card, setCard] = useState("");
  const command = useCommand("salary_command", async () => {
    setScenario(null);
    setResult(null);
    await list.reload();
    await onDone();
  });
  useEffect(() => {
    void list.reload();
  }, [revision]);
  const openScenario = (w: WishlistItem) => {
    setScenario(w);
    setSimMonth(month);
    setAmount(String(w.amount_minor / 100));
    setMethod(w.method);
    setChannel(w.payment_channel ?? "cash");
    setPeriods(w.periods);
    setCard(w.card_id ?? data.profiles[0]?.card_id ?? "");
    setResult(null);
    setError("");
  };
  const rows = sortByRecorded(list.rows);
  const active = rows.filter((w) => !w.deleted_at && !w.cancelled_at);
  const cancelled = rows.filter((w) => !w.deleted_at && w.cancelled_at);
  async function simulate(e: React.FormEvent) {
    e.preventDefault();
    try {
      setError("");
      const r = await supabase!.rpc("salary_snapshot", {
        p_month: month + "-01",
        p_scenario: {
          wishlist_id: scenario!.id,
          month: simMonth + "-01",
          amount_minor: parseMoney(amount),
          method,
          payment_channel: method === "cash" ? channel : null,
          periods,
          card_id: method === "cash" ? null : card,
        },
      });
      if (r.error) throw Error();
      setResult(r.data as SalarySnapshot);
    } catch {
      setError(tr("m423"));
    }
  }
  return (
    <>
      <div className="section-intro">
        <div>
          <h1>{tr("m424")}</h1>
        </div>
        <button onClick={() => onAdd({ type: "wish_create" })}>
          {tr("m426")}
        </button>
      </div>
      {[error, list.error, command.error].filter(Boolean).map((v, i) => (
        <ErrorMessage key={i}>{v}</ErrorMessage>
      ))}
      {list.loading ? (
        <p role="status">{tr("m091")}</p>
      ) : !active.length ? (
        <Empty>{tr("m427")}</Empty>
      ) : (
        active.map((w) => (
          <article className="wishlist-tile" key={w.id}>
            <div className="wish-visual">
              <Icon name={w.emoji} />
            </div>
            <div className="grow">
              <div className="section-head">
                <h2>{w.title}</h2>
                <strong>{M(w.amount_minor)}</strong>
              </div>
              {w.created_at && (
                <small className="operation-date">
                  {tr("opAdded")}: {formatDate(w.created_at)}
                </small>
              )}
              <ItemNotes entity="wishlist" id={w.id} />
              <p>
                {methodName(w.method, w.payment_channel)}
                {w.method === "credit" ? " · " + w.periods + tr("m428") : ""}
              </p>
              {w.approved_series_id ? (
                <>
                  <button
                    className="quiet"
                    disabled={command.busy}
                    onClick={() => onAdd({ type: "wish_edit", wish: w })}
                  >
                    {tr("m429")}
                  </button>
                  <span className="badge">
                    {tr("m430")} {w.approved_month?.slice(0, 7)}
                  </span>
                  <button
                    className="quiet"
                    disabled={command.busy}
                    onClick={() =>
                      void command.run("wish_unapprove", { id: w.id })
                    }
                  >
                    {tr("m431")}
                  </button>
                </>
              ) : (
                <div className="row-actions">
                  <Disclosure label={tr("uxMore")}>
                    <button onClick={() => openScenario(w)}>
                      {tr("m432")}
                    </button>
                  </Disclosure>
                  <button
                    disabled={command.busy || !navigator.onLine}
                    onClick={() =>
                      void command.run("wish_approve", {
                        id: w.id,
                        month: month + "-01",
                      })
                    }
                  >
                    {tr("m433")} {month}
                  </button>
                  <button
                    className="quiet"
                    onClick={() => onAdd({ type: "wish_edit", wish: w })}
                  >
                    {tr("m303")}
                  </button>
                </div>
              )}
              <Disclosure label={tr("uxItemActions")}>
                <button
                  className="quiet danger"
                  disabled={command.busy}
                  onClick={() => {
                    if (window.confirm(tr("m434")))
                      void command.run("wish_cancel", { id: w.id });
                  }}
                >
                  {tr("m435")}
                </button>
                <button
                  className="quiet danger"
                  disabled={command.busy}
                  onClick={() => {
                    if (window.confirm(tr("m436")))
                      void command.run("wish_delete", { id: w.id });
                  }}
                >
                  {tr("m437")}
                </button>
              </Disclosure>
            </div>
          </article>
        ))
      )}
      {cancelled.length > 0 && (
        <Disclosure className="panel" label={tr("uxWishArchive")}>
          {cancelled.length > 0 && (
            <section className="panel">
              <h2>{tr("m438")}</h2>
              {cancelled.map((w) => (
                <article className="wishlist-tile" key={w.id}>
                  <div className="grow">
                    <h3>{w.title}</h3>
                    {w.created_at && (
                      <small className="operation-date">
                        {tr("opAdded")}: {formatDate(w.created_at)}
                      </small>
                    )}
                    <ItemNotes entity="wishlist" id={w.id} />
                    <span className="badge">{tr("m439")}</span>
                    <div className="row-actions">
                      <button
                        onClick={() => onAdd({ type: "wish_edit", wish: w })}
                      >
                        {tr("m303")}
                      </button>
                      <button
                        className="quiet danger"
                        disabled={command.busy}
                        onClick={() => {
                          if (window.confirm(tr("m440")))
                            void command.run("wish_delete", { id: w.id });
                        }}
                      >
                        {tr("m304")}
                      </button>
                      <button
                        disabled={command.busy}
                        onClick={() => {
                          if (window.confirm(tr("m441")))
                            void command.run("wish_restore", { id: w.id });
                        }}
                      >
                        {tr("m442")}
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </section>
          )}
        </Disclosure>
      )}
      {scenario && (
        <section className="panel scenario-panel">
          <div className="section-head">
            <h2>
              {tr("m443")} {scenario.title}
            </h2>
            <button className="quiet" onClick={() => setScenario(null)}>
              {tr("m444")}
            </button>
          </div>
          <p>{tr("m445")}</p>
          <form onSubmit={simulate}>
            <label>
              {tr("m446")}
              <input
                type="month"
                value={simMonth}
                onChange={(e) => {
                  setSimMonth(e.target.value);
                  setResult(null);
                }}
                required
              />
            </label>
            <label>
              {tr("m447")}
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setResult(null);
                }}
                required
              />
            </label>
            <label>
              {tr("m448")}
              <select
                aria-label={tr("m448")}
                value={method === "cash" ? channel : "visa"}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "cash" || v === "debit") {
                    setMethod("cash");
                    setChannel(v);
                  } else setMethod(v);
                  setResult(null);
                }}
              >
                <option value="cash">{tr("cash")}</option>
                <option value="debit">{tr("debit")}</option>
                {["bank", "split"].includes(channel) && (
                  <option value={channel}>{tr("legacyChannel")}</option>
                )}
                {data.profiles.length > 0 && (
                  <option value="visa">{tr("m449")}</option>
                )}
              </select>
            </label>
            {method !== "cash" && (
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={method === "credit"}
                  onChange={(e) => {
                    setMethod(e.target.checked ? "credit" : "visa");
                    setResult(null);
                  }}
                />
                {tr("m384")}
              </label>
            )}
            {method !== "cash" && (
              <label>
                {tr("m451")}
                <select
                  aria-label={tr("m451")}
                  value={card}
                  onChange={(e) => {
                    setCard(e.target.value);
                    setResult(null);
                  }}
                  required
                >
                  <option disabled value="">
                    {tr("m452")}
                  </option>
                  {data.profiles.map((p) => (
                    <option key={p.card_id} value={p.card_id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {method === "credit" && (
              <label>
                {tr("m453")}
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={periods}
                  onChange={(e) => {
                    setPeriods(Number(e.target.value));
                    setResult(null);
                  }}
                  required
                />
              </label>
            )}
            <button>{tr("m454")}</button>
          </form>
          {result && (
            <div className="scenario-result">
              <p>
                {tr("m455")} {month}
              </p>
              <strong>
                {M(data.remaining_minor)} ← {M(result.remaining_minor)}
              </strong>
              <p>
                {tr("m456")} {M(result.safe_minor)}
              </p>
              <h3>{tr("m457")}</h3>
              {result.scenario_effects.map((e, i) => (
                <p key={i}>
                  {e.month.slice(0, 7)} · {M(e.amount_minor)}
                </p>
              ))}
              <button
                className="primary"
                disabled={command.busy}
                onClick={() =>
                  void command.run("wish_approve", {
                    id: scenario.id,
                    month: simMonth + "-01",
                    amount_minor: parseMoney(amount),
                    method,
                    payment_channel: method === "cash" ? channel : null,
                    periods: method === "credit" ? periods : 1,
                    card_id: method === "cash" ? null : card,
                  })
                }
              >
                {tr("m458")}
              </button>
              <p className="footnote">{tr("m459")}</p>
            </div>
          )}
        </section>
      )}
    </>
  );
}
