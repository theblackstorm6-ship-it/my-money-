import { ItemNotes } from "../../components/ui/ItemNotes";
import { Icon } from "../../components/ui/Icon";
import { t as tr, formatDate } from "../../lib/i18n";
import { ManagementActions } from "./RecordActions";
import { useCommand } from "../../hooks/useRows";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase/client";
import type { Account } from "../../types";
import { Empty, ErrorMessage } from "../../components/ui/State";
import {
  displayMoney as M,
  type SalarySnapshot,
  type CreditEvent,
  type SmartIntent,
} from "./model";

export function Cards({
  data,
  accounts,
  onAdd,
  revision,
  onDone,
}: {
  data: SalarySnapshot;
  accounts: Account[];
  onAdd: (i: SmartIntent) => void;
  revision: number;
  onDone: () => Promise<void>;
}) {
  const names: Record<string, string> = {
    purchase: tr("m219"),
    installment: tr("m059"),
    cash_advance: tr("m220"),
    repayment: tr("m221"),
    refund: tr("m222"),
    opening: tr("m223"),
    correction: tr("m224"),
  };

  const command = useCommand("salary_command", onDone);
  const [selected, setSelected] = useState(""),
    [events, setEvents] = useState<CreditEvent[]>([]),
    [offset, setOffset] = useState(0),
    [error, setError] = useState("");
  const card =
    data.profiles.find((c) => c.card_id === selected) ?? data.profiles[0];
  async function editEvent(e: CreditEvent, undo = false) {
    if (e.kind === "correction") {
      const r = await supabase!
        .from("credit_events")
        .select("*")
        .eq("id", e.reference_id!)
        .single();
      if (r.error) setError(tr("m225"));
      else
        onAdd({
          type: "credit_correct",
          event: r.data,
          correctionAmount: undo ? e.original_minor : undefined,
          deleting: undo,
        });
    } else
      onAdd({
        type: ["purchase", "installment", "opening"].includes(e.kind)
          ? "credit_correct"
          : e.kind === "repayment"
            ? "credit_repay"
            : e.kind === "refund"
              ? "credit_refund"
              : "credit_advance",
        event: e,
      });
  }
  const cancelEvent = (e: CreditEvent, deleting = false) => {
    if (e.kind === "correction") void editEvent(e, true);
    else onAdd({ type: "credit_cancel", event: e, deleting });
  };
  useEffect(() => {
    let live = true;
    if (!card) return;
    void (async () => {
      const r = await supabase!
        .from("credit_events")
        .select("*")
        .eq("card_id", card.card_id)
        .order("created_at", { ascending: false })
        .order("id")
        .range(offset, offset + 49);
      if (live) {
        if (r.error) setError(tr("m226"));
        else {
          setEvents(r.data ?? []);
          setError("");
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [card?.card_id, offset, revision]);
  return (
    <>
      <div className="section-intro">
        <div>
          <h1>{tr("m227")}</h1>
          <p>{tr("m228")}</p>
        </div>
        <button onClick={() => onAdd({ type: "credit_configure" })}>
          {tr("m229")}
        </button>
      </div>
      {accounts
        .filter(
          (a) =>
            a.kind === "credit_card" &&
            !data.archived_card_ids?.includes(a.id) &&
            !data.profiles.some((p) => p.card_id === a.id),
        )
        .map((a) => (
          <div className="notice" key={a.id}>
            <strong>{a.name}</strong>
            <p>{tr("m230")}</p>
            <button
              onClick={() =>
                onAdd({ type: "credit_configure", accountId: a.id })
              }
            >
              {tr("m231")}
            </button>
          </div>
        ))}
      {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
      {data.profiles.length ? (
        <>
          <div className="card-selector">
            {data.profiles.map((p, i) => (
              <div key={p.card_id} className="card-with-notes">
                <button
                  className={
                    "bank-card card-tone-" +
                    (i % 3) +
                    (card?.card_id === p.card_id ? " selected" : "")
                  }
                  onClick={() => {
                    setSelected(p.card_id);
                    setOffset(0);
                  }}
                >
                  <span className="card-bank">
                    {p.bank || tr("m232")} <Icon name="card" />
                  </span>
                  <strong>{p.name}</strong>
                  <small>{tr("m233")}</small>
                  <b>{M(p.available_minor)}</b>
                  <span className="card-footer">
                    {tr("m234")} {M(p.limit_minor)}{" "}
                    <span>
                      {tr("m235")} {p.statement_day} {tr("m236")} {p.due_day}
                    </span>
                  </span>
                </button>
                <ItemNotes entity="account" id={p.card_id} />
              </div>
            ))}
          </div>
          {card && (
            <>
              <div className="actions">
                <button
                  className="primary"
                  onClick={() =>
                    onAdd({ type: "credit_purchase", accountId: card.card_id })
                  }
                >
                  {tr("m237")}
                </button>
                <button
                  onClick={() =>
                    onAdd({ type: "credit_repay", accountId: card.card_id })
                  }
                >
                  {tr("m071")}
                </button>
                <button
                  aria-label={tr("m238")}
                  onClick={() =>
                    onAdd({ type: "credit_configure", profile: card })
                  }
                >
                  ⚙
                </button>
              </div>
              <section className="panel">
                <ManagementActions
                  busy={command.busy}
                  onEdit={() =>
                    onAdd({ type: "credit_configure", profile: card })
                  }
                  onDelete={() => {
                    if (window.confirm(tr("m239")))
                      void command.run("card_archive", {
                        card_id: card.card_id,
                      });
                  }}
                  onCancel={() => {
                    if (window.confirm(tr("m240")))
                      void command.run("card_archive", {
                        card_id: card.card_id,
                      });
                  }}
                  cancelLabel={tr("m241")}
                />
                <p className="small muted">{tr("m242")}</p>
                <h2>{tr("m243")}</h2>
                <p>
                  {BigInt(card.balance_minor) > 0n ? tr("m244") : tr("m245")}:{" "}
                  <strong>
                    {M(
                      BigInt(card.balance_minor) > 0n
                        ? card.balance_minor
                        : -BigInt(card.balance_minor),
                    )}
                  </strong>
                </p>
                {BigInt(card.unallocated_remaining_minor) > 0n && (
                  <div className="notice">
                    <strong>
                      {tr("m246")} {M(card.unallocated_remaining_minor)}
                    </strong>
                    <p>
                      {tr("m247")} {card.opening_due}
                      {tr("m248")}
                    </p>
                    <button
                      onClick={() =>
                        onAdd({
                          type: "credit_opening",
                          accountId: card.card_id,
                        })
                      }
                    >
                      {tr("m249")}
                    </button>
                  </div>
                )}
                <h3>{tr("m250")}</h3>
                {data.credit_dues
                  .filter((d) => d.card_id === card.card_id)
                  .map((d, i) => (
                    <div className="due-line" key={d.id ?? i}>
                      <div>
                        <strong>{d.title}</strong>
                        <ItemNotes
                          entity={
                            d.source === "planned"
                              ? "salary_rule"
                              : "credit_event"
                          }
                          id={d.series_id ?? d.event_id ?? d.id!}
                          month={d.plan_month?.slice(0, 7)}
                        />
                        <small>
                          {formatDate(d.due_date)} ·{" "}
                          {d.source === "planned" ? tr("m251") : tr("m143")}
                        </small>
                      </div>
                      {d.source === "posted" && d.id && (
                        <button
                          className="quiet danger"
                          disabled={command.busy}
                          onClick={() => {
                            if (window.confirm(tr("m252")))
                              void command.run("credit_due_cancel", {
                                due_id: d.id,
                              });
                          }}
                        >
                          {tr("m253")}
                        </button>
                      )}
                      <div>
                        <b>{M(d.gross_minor)}</b>
                        <small>
                          {tr("m254")} {M(d.remaining_minor)}
                        </small>
                      </div>
                    </div>
                  ))}
              </section>
              <section className="panel">
                <h2>{tr("m255")}</h2>
                {error && <ErrorMessage>{error}</ErrorMessage>}
                {events.length ? (
                  events.map((e) => (
                    <article
                      className={
                        "event-line " + (e.cancelled ? "cancelled" : "")
                      }
                      key={e.id}
                    >
                      <div>
                        <strong>{e.title}</strong>
                        <ItemNotes entity="credit_event" id={e.id} />
                        <p>
                          {names[e.kind]} · {formatDate(e.event_date)} ·{" "}
                          {M(e.amount_minor)}
                          {e.cancelled ? tr("m256") : ""}
                        </p>
                      </div>
                      {!e.cancelled && (
                        <div className="row-actions">
                          {["purchase", "installment"].includes(e.kind) && (
                            <>
                              <button
                                onClick={() =>
                                  onAdd({ type: "credit_refund", event: e })
                                }
                              >
                                {tr("m222")}
                              </button>
                            </>
                          )}
                          <ManagementActions
                            busy={command.busy}
                            onEdit={() => void editEvent(e)}
                            onDelete={() => cancelEvent(e, true)}
                            onCancel={() => cancelEvent(e)}
                            onStop={
                              ["purchase", "installment"].includes(e.kind)
                                ? () => {
                                    if (window.confirm(tr("m257")))
                                      void command.run("credit_plan_stop", {
                                        event_id: e.id,
                                        month: data.month,
                                      });
                                  }
                                : undefined
                            }
                            stopLabel={tr("m258")}
                          />
                        </div>
                      )}
                    </article>
                  ))
                ) : (
                  <Empty>{tr("m259")}</Empty>
                )}
                <div className="actions">
                  <button
                    disabled={!offset}
                    onClick={() => setOffset((n) => Math.max(0, n - 50))}
                  >
                    {tr("m260")}
                  </button>
                  <button
                    disabled={events.length < 50}
                    onClick={() => setOffset((n) => n + 50)}
                  >
                    {tr("m261")}
                  </button>
                </div>
              </section>
            </>
          )}
        </>
      ) : (
        <Empty>{tr("m262")}</Empty>
      )}
    </>
  );
}
