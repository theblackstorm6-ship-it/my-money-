import type { CardDetails, ReliableCreditEvent } from "./CreditWorkflowForm";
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
    [error, setError] = useState(""),
    [details, setDetails] = useState<CardDetails | null>(null),
    [loading, setLoading] = useState(false),
    [retry, setRetry] = useState(0);
  const enhanced = data.credit_workflow_version === 11;
  const card =
    data.profiles.find((c) => c.card_id === selected) ?? data.profiles[0];
  const visibleEvents = events.filter((e) => e.card_id === card?.card_id);
  async function editEvent(e: CreditEvent, undo = false) {
    if (
      enhanced &&
      ["purchase", "installment", "opening", "repayment", "refund"].includes(
        e.kind,
      )
    ) {
      onAdd({ type: "credit_correct", event: e });
      return;
    }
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
    setEvents([]);
    setDetails(null);
    setError("");
    if (!card) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void (async () => {
      const r = enhanced
        ? await supabase!.rpc("credit_card_details", {
            p_card_id: card.card_id,
            p_offset: offset,
          })
        : await supabase!
            .from("credit_events")
            .select("*")
            .eq("card_id", card.card_id)
            .order("created_at", { ascending: false })
            .order("id")
            .range(offset, offset + 49);
      if (live) {
        setLoading(false);
        if (r.error) {
          setEvents([]);
          setDetails(null);
          setError(tr("ccLoadError"));
        } else {
          if (enhanced) {
            setDetails(r.data as CardDetails);
            setEvents((r.data as CardDetails).events);
          } else setEvents(r.data ?? []);
          setError("");
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [card?.card_id, offset, revision, enhanced, retry]);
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
      {!enhanced && <p className="notice">{tr("ccMigration")}</p>}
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
              {enhanced &&
                details &&
                details.profile.card_id === card.card_id && (
                  <section
                    className="panel credit-overview"
                    aria-label={tr("ccOverview")}
                  >
                    <h2>{details.profile.name}</h2>
                    <div className="credit-metrics">
                      <div>
                        <span>{tr("ccLimit")}</span>
                        <strong>{M(details.profile.limit_minor)}</strong>
                      </div>
                      <div>
                        <span>{tr("ccAvailable")}</span>
                        <strong>{M(details.profile.available_minor)}</strong>
                      </div>
                      <div>
                        <span>{tr("ccOutstanding")}</span>
                        <strong>
                          {M(
                            BigInt(details.profile.balance_minor) < 0n
                              ? -BigInt(details.profile.balance_minor)
                              : 0n,
                          )}
                        </strong>
                      </div>
                      {BigInt(details.profile.balance_minor) > 0n && (
                        <div>
                          <span>{tr("ccCreditBalance")}</span>
                          <strong>{M(details.profile.balance_minor)}</strong>
                        </div>
                      )}
                      <div>
                        <span>{tr("ccBankStatement")}</span>
                        <strong>
                          {details.statement?.bank_reported
                            ? M(details.statement.closing_minor)
                            : tr("ccNotEntered")}
                        </strong>
                      </div>
                      <div>
                        <span>{tr("ccStatementRemaining")}</span>
                        <strong>
                          {details.statement?.bank_reported
                            ? M(details.statement.remaining_minor)
                            : "—"}
                        </strong>
                      </div>
                      <div>
                        <span>{tr("ccMinimum")}</span>
                        <strong>
                          {details.statement?.minimum_minor != null
                            ? M(details.statement.minimum_minor)
                            : tr("ccNotSet")}
                        </strong>
                      </div>
                      <div>
                        <span>{tr("ccPaymentDue")}</span>
                        <strong>
                          {details.statement?.due_date || details.next_due
                            ? formatDate(
                                details.statement?.due_date ?? details.next_due,
                              )
                            : tr("ccSeeSchedule")}
                        </strong>
                      </div>
                      <div>
                        <span>{tr("ccNextClosing")}</span>
                        <strong>{formatDate(details.next_closing)}</strong>
                      </div>
                    </div>
                    {details.statement && (
                      <ItemNotes entity="statement" id={details.statement.id} />
                    )}
                    <p className="small muted">{tr("ccStatementDistinct")}</p>
                    {details.statement && !details.statement.bank_reported && (
                      <p className="small muted">{tr("ccComputedStatement")}</p>
                    )}
                    <button
                      onClick={() =>
                        onAdd({
                          type: "credit_statement",
                          accountId: card.card_id,
                        })
                      }
                    >
                      {tr("ccRecordStatement")}
                    </button>
                  </section>
                )}
              <section className="panel">
                <details open={!enhanced}>
                  <summary>{tr("ccAdvancedCard")}</summary>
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
                </details>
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
                      {!enhanced && d.source === "posted" && d.id && (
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
                {error && (
                  <>
                    <ErrorMessage>{error}</ErrorMessage>
                    <button onClick={() => setRetry((n) => n + 1)}>
                      {tr("ccRetry")}
                    </button>
                  </>
                )}
                {loading && <p role="status">{tr("ccLoading")}</p>}
                {visibleEvents.length ? (
                  visibleEvents.map((e) => (
                    <article
                      className={
                        "event-line " + (e.cancelled ? "cancelled" : "")
                      }
                      key={e.id}
                      data-event-kind={e.kind}
                      data-event-id={e.id}
                    >
                      <div>
                        <strong>{e.title}</strong>
                        <ItemNotes entity="credit_event" id={e.id} />
                        {enhanced && (e as ReliableCreditEvent).category && (
                          <small>
                            {tr("ccCategory")}:{" "}
                            {(e as ReliableCreditEvent).category}
                          </small>
                        )}
                        {enhanced && e.kind === "installment" && (
                          <InstallmentSummary
                            event={e as ReliableCreditEvent}
                          />
                        )}
                        {enhanced &&
                          !e.cancelled &&
                          ["purchase", "installment"].includes(e.kind) &&
                          (BigInt((e as ReliableCreditEvent).refunded_minor) >
                            0n ||
                            BigInt((e as ReliableCreditEvent).paid_minor) >
                              0n) && (
                            <div className="chips">
                              {BigInt(
                                (e as ReliableCreditEvent).refunded_minor,
                              ) > 0n && (
                                <>
                                  <span className="badge">
                                    {tr(
                                      BigInt(
                                        (e as ReliableCreditEvent).net_minor,
                                      ) === 0n
                                        ? "ccFullyRefunded"
                                        : "ccPartiallyRefunded",
                                    )}
                                    :{" "}
                                    {M(
                                      (e as ReliableCreditEvent).refunded_minor,
                                    )}
                                  </span>
                                  <small>
                                    {tr("ccNetTotal")}:{" "}
                                    {M((e as ReliableCreditEvent).net_minor)}
                                  </small>
                                </>
                              )}
                              {BigInt((e as ReliableCreditEvent).paid_minor) >
                                0n && (
                                <span className="badge">
                                  {tr("ccAllocatedPayment")}:{" "}
                                  {M((e as ReliableCreditEvent).paid_minor)}
                                </span>
                              )}
                            </div>
                          )}
                        <p>
                          {names[e.kind]} · {formatDate(e.event_date)} ·{" "}
                          {M(e.amount_minor)}
                          {e.cancelled ? tr("m256") : ""}
                        </p>
                      </div>
                      {enhanced && (
                        <button
                          onClick={() =>
                            onAdd({ type: "credit_details", event: e })
                          }
                        >
                          {tr("ccDetails")}
                        </button>
                      )}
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
                          {enhanced && e.kind === "correction" ? (
                            <button onClick={() => void editEvent(e)}>
                              {tr("ccOpenOriginal")}
                            </button>
                          ) : enhanced ? (
                            <>
                              <button onClick={() => void editEvent(e)}>
                                {tr("m303")}
                              </button>
                              <button
                                className="quiet danger"
                                onClick={() => cancelEvent(e)}
                              >
                                {tr("ccCancelAction")}
                              </button>
                              {["installment", "opening"].includes(e.kind) && (
                                <button
                                  onClick={() =>
                                    onAdd({
                                      type: "credit_reschedule",
                                      event: e,
                                    })
                                  }
                                >
                                  {tr("ccReschedule")}
                                </button>
                              )}
                              {e.kind === "installment" && (
                                <button
                                  onClick={() =>
                                    onAdd({ type: "credit_stop", event: e })
                                  }
                                >
                                  {tr("ccStopPlan")}
                                </button>
                              )}
                            </>
                          ) : (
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
                          )}
                        </div>
                      )}
                    </article>
                  ))
                ) : !loading && !error ? (
                  <Empty>{tr("m259")}</Empty>
                ) : null}
                <div className="actions">
                  <button
                    disabled={!offset}
                    onClick={() => setOffset((n) => Math.max(0, n - 50))}
                  >
                    {tr("m260")}
                  </button>
                  <button
                    disabled={visibleEvents.length < 50}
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

function InstallmentSummary({ event }: { event: ReliableCreditEvent }) {
  const left = event.dues.filter((d) => BigInt(d.remaining_minor) > 0n);
  const total = left.reduce((n, d) => n + BigInt(d.remaining_minor), 0n);
  return (
    <div className="installment-summary">
      <p>
        {tr("ccNextInstallment")}:{" "}
        {left[0]
          ? M(left[0].gross_minor) +
            " · " +
            tr("ccOutstanding") +
            ": " +
            M(left[0].remaining_minor) +
            " · " +
            formatDate(left[0].due_date)
          : tr("ccSettled")}
      </p>
      <p>
        {tr("ccScheduleLeft")}: {left.length} · {tr("ccRemainingTotal")}:{" "}
        {M(total)}
      </p>
      <p>
        {tr("ccCompletion")}: {formatDate(left.at(-1)?.due_date)}
      </p>
      {event.fee_minor > 0 && (
        <p>
          {tr("ccExplicitCharges")}: {M(event.fee_minor)}
        </p>
      )}
    </div>
  );
}
