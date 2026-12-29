import { UnpaidFirstList } from "../../components/ui/UnpaidFirstList";
import { RecordedRepayments } from "./RecordedRepayments";
import { CreditReconciliation } from "./CreditReconciliation";
import { Disclosure } from "../../components/ui/Disclosure";
import type { RepaymentState, RepaymentTarget } from "./PurchaseRepaymentForm";
import { cairoDate } from "../../lib/financial/dates";
import type { CardDetails, ReliableCreditEvent } from "./CreditWorkflowForm";
import { ItemNotes } from "../../components/ui/ItemNotes";
import { Icon } from "../../components/ui/Icon";
import { t as tr, formatDate, formatRecordedTime } from "../../lib/i18n";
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
  const [logOpen, setLogOpen] = useState(false),
    [sort, setSort] = useState("effective"),
    [filter, setFilter] = useState("all");
  const [repaymentState, setRepaymentState] = useState<RepaymentState | null>(
    null,
  );
  const allocationReady = data.repayment_version === 14;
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
        .eq(
          "id",
          (e.audit_data as { replacement_id?: string } | null)
            ?.replacement_id ?? e.reference_id!,
        )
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
  async function openPurchase(id: string, type = "credit_correct") {
    const result = await supabase!.rpc("credit_event_details", {
      p_event_id: id,
    });
    if (result.error) setError(tr("ccLoadError"));
    else onAdd({ type, event: result.data });
  }
  const cancelEvent = (e: CreditEvent, deleting = false) => {
    if (e.kind === "correction") void editEvent(e, true);
    else onAdd({ type: "credit_cancel", event: e, deleting });
  };
  useEffect(() => {
    let live = true;
    setEvents([]);
    setDetails(null);
    setRepaymentState(null);
    setError("");
    if (!card) {
      setLoading(false);
      return;
    }
    setLoading(true);
    void (async () => {
      const r = allocationReady
        ? await supabase!.rpc("credit_repayment_state", {
            p_card_id: card.card_id,
            p_offset: offset,
            p_sort: sort,
            p_filter: filter,
          })
        : enhanced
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
            if (allocationReady) setRepaymentState(r.data as RepaymentState);
            setEvents((r.data as CardDetails).events);
          } else setEvents(r.data ?? []);
          setError("");
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [
    card?.card_id,
    offset,
    revision,
    enhanced,
    retry,
    allocationReady,
    sort,
    filter,
  ]);
  return (
    <>
      <div className="section-intro">
        <div>
          <h1>{tr("m227")}</h1>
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
                    "card-choice card-tone-" +
                    (i % 3) +
                    (card?.card_id === p.card_id ? " selected" : "")
                  }
                  aria-pressed={card?.card_id === p.card_id}
                  onClick={() => {
                    setSelected(p.card_id);
                    setOffset(0);
                  }}
                >
                  <Icon name="card" />
                  <strong>{p.name}</strong>
                </button>
                <ItemNotes entity="account" id={p.card_id} />
              </div>
            ))}
          </div>
          {card && (
            <>
              <div className="actions credit-actions">
                <button
                  onClick={() =>
                    onAdd({
                      type: allocationReady
                        ? "credit_allocate"
                        : "credit_repay",
                      accountId: card.card_id,
                    })
                  }
                >
                  {tr(allocationReady ? "uxPaySeveral" : "m071")}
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
                    <div
                      className="credit-metrics credit-primary"
                      data-testid="credit-primary"
                    >
                      <div>
                        <span>{tr("uxCreditDebt")}</span>
                        <strong>
                          {M(
                            BigInt(details.profile.balance_minor) < 0n
                              ? -BigInt(details.profile.balance_minor)
                              : 0n,
                          )}
                        </strong>
                      </div>
                      <div>
                        <span>{tr("uxCreditMonth")}</span>
                        <strong>
                          {M(
                            data.credit_dues
                              .filter((d) => d.card_id === card.card_id)
                              .reduce(
                                (sum, d) => sum + BigInt(d.remaining_minor),
                                0n,
                              ),
                          )}
                        </strong>
                      </div>
                      <div>
                        <span>{tr("uxCreditNext")}</span>
                        <strong>
                          {formatDate(
                            [
                              details.next_due,
                              ...data.credit_dues
                                .filter(
                                  (d) =>
                                    d.card_id === card.card_id &&
                                    BigInt(d.remaining_minor) > 0n,
                                )
                                .map((d) => d.due_date),
                            ]
                              .filter((d): d is string => !!d)
                              .sort()[0],
                          )}
                        </strong>
                      </div>
                    </div>
                    {repaymentState &&
                      BigInt(repaymentState.unallocated_minor) > 0n && (
                        <div
                          className="notice credit-unallocated"
                          data-testid="credit-unallocated"
                        >
                          <div className="due-line">
                            <span>{tr("ccUnallocatedTitle")}</span>
                            <strong>
                              {M(repaymentState.unallocated_minor)}
                            </strong>
                          </div>
                          <p className="small">{tr("ccUnallocatedHint")}</p>
                          <button
                            className="primary"
                            onClick={() =>
                              onAdd({
                                type: "credit_allocate",
                                accountId: card.card_id,
                                allocateExisting: true,
                              })
                            }
                          >
                            {tr("ccAllocateNow")}
                          </button>
                        </div>
                      )}
                    <Disclosure>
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
                          <span>
                            {tr(
                              details.statement?.bank_reported
                                ? "ccPaymentDue"
                                : "paNextPlannedDue",
                            )}
                          </span>
                          <strong>
                            {details.statement?.due_date || details.next_due
                              ? formatDate(
                                  details.statement?.due_date ??
                                    details.next_due,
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
                        <ItemNotes
                          entity="statement"
                          id={details.statement.id}
                          allowEmpty
                        />
                      )}
                      <p className="small muted">{tr("ccStatementDistinct")}</p>
                      {details.statement &&
                        !details.statement.bank_reported && (
                          <p className="small muted">
                            {tr("ccComputedStatement")}
                          </p>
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
                    </Disclosure>
                  </section>
                )}
              {allocationReady ? (
                <section className="panel purchase-dues">
                  <h2>{tr("paSchedule")}</h2>

                  {loading && <p role="status">{tr("ccLoading")}</p>}
                  {error && (
                    <>
                      <ErrorMessage>{error}</ErrorMessage>
                      <button onClick={() => setRetry((n) => n + 1)}>
                        {tr("ccRetry")}
                      </button>
                    </>
                  )}
                  {repaymentState?.targets.length === 0 && (
                    <p>{tr("paNoDues")}</p>
                  )}
                  {repaymentState && (
                    <UnpaidFirstList
                      items={repaymentState.targets}
                      remaining={(d) => d.remaining_minor}
                      date={(d) => d.due_date}
                      operation={(d) => d.purchase_date}
                      id={(d) => d.id}
                      renderItem={(d) => (
                        <article
                          className="purchase-due"
                          key={d.id}
                          data-due-id={d.id}
                        >
                          <div>
                            <h3>
                              {d.title}
                              {d.periods > 1
                                ? ` · ${d.sequence}/${d.periods}`
                                : ""}
                            </h3>
                            <small className="operation-date">
                              {tr("opDate")}: {formatDate(d.purchase_date)}
                            </small>
                            <ItemNotes entity="credit_event" id={d.event_id} />
                            <span className="badge">
                              {tr(
                                BigInt(d.remaining_minor) === 0n
                                  ? "paPaid"
                                  : BigInt(d.paid_minor) > 0n
                                    ? "paPartial"
                                    : d.due_date > cairoDate()
                                      ? "paFuture"
                                      : "paUnpaid",
                              )}
                            </span>
                          </div>
                          <div className="due-line">
                            <strong>{M(d.remaining_minor)}</strong>
                            <small>
                              {tr("paDue")}: {formatDate(d.due_date)}
                            </small>
                          </div>
                          <PurchaseProgress
                            due={d}
                            purchaseRemaining={repaymentState.targets
                              .filter((t) => t.event_id === d.event_id)
                              .reduce(
                                (sum, t) => sum + BigInt(t.remaining_minor),
                                0n,
                              )}
                          />
                          <Disclosure label={tr("uxDetails")}>
                            <div className="row-actions">
                              <button
                                onClick={() => void openPurchase(d.event_id)}
                              >
                                {tr("m303")}
                              </button>
                              {["purchase", "installment"].includes(d.kind) && (
                                <button
                                  onClick={() =>
                                    void openPurchase(
                                      d.event_id,
                                      "credit_refund",
                                    )
                                  }
                                >
                                  {tr("m222")}
                                </button>
                              )}
                            </div>
                            <button
                              onClick={() =>
                                onAdd({
                                  type: "notes_edit",
                                  noteTarget: {
                                    entity: "credit_event",
                                    id: d.event_id,
                                  },
                                })
                              }
                            >
                              {tr("notesAdd")}
                            </button>
                            <dl>
                              <div>
                                <dt>{tr("paOriginal")}</dt>
                                <dd>{formatDate(d.purchase_date)}</dd>
                              </div>
                              <div>
                                <dt>{tr("paDue")}</dt>
                                <dd>{formatDate(d.due_date)}</dd>
                              </div>
                              <div>
                                <dt>{tr("paOriginalAmount")}</dt>
                                <dd>{M(d.original_minor)}</dd>
                              </div>
                              <div>
                                <dt>{tr("paDueAmount")}</dt>
                                <dd>{M(d.gross_minor)}</dd>
                              </div>
                              <div>
                                <dt>{tr("paAllocated")}</dt>
                                <dd>{M(d.paid_minor)}</dd>
                              </div>
                              <div>
                                <dt>{tr("paRemaining")}</dt>
                                <dd>
                                  <b>{M(d.remaining_minor)}</b>
                                </dd>
                              </div>
                            </dl>
                          </Disclosure>
                          {BigInt(d.remaining_minor) > 0n && (
                            <div className="pay-actions">
                              <button
                                className="primary"
                                onClick={() =>
                                  onAdd({
                                    type: "credit_allocate",
                                    accountId: card.card_id,
                                    dueIds: [d.id],
                                  })
                                }
                              >
                                {tr("paPay")}
                              </button>
                              <button
                                className="quiet"
                                onClick={() =>
                                  onAdd({
                                    type: "credit_allocate",
                                    accountId: card.card_id,
                                    dueIds: [d.id],
                                    partial: true,
                                  })
                                }
                              >
                                {tr("paPayPart")}
                              </button>
                            </div>
                          )}
                        </article>
                      )}
                    />
                  )}
                  <Disclosure>
                    {repaymentState && (
                      <p>
                        {tr("paFutureTotal")}:{" "}
                        <b>
                          {M(
                            repaymentState.targets
                              .filter((d) => d.due_date > cairoDate())
                              .reduce(
                                (sum, d) => sum + BigInt(d.remaining_minor),
                                0n,
                              ),
                          )}
                        </b>
                      </p>
                    )}
                    {repaymentState && (
                      <p>
                        {tr("paUnallocated")}:{" "}
                        <strong>{M(repaymentState.unallocated_minor)}</strong>
                      </p>
                    )}
                    <p>
                      <button
                        className="quiet"
                        onClick={() =>
                          onAdd({
                            type: "credit_repay",
                            accountId: card.card_id,
                          })
                        }
                      >
                        {tr("paAdvanced")}
                      </button>
                    </p>
                  </Disclosure>
                </section>
              ) : (
                <p className="notice">{tr("paMigration")}</p>
              )}
              <Disclosure
                label={tr("ccMoreSections")}
                className="cards-more"
                open={!enhanced}
              >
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
                      {BigInt(card.balance_minor) > 0n
                        ? tr("m244")
                        : tr("m245")}
                      :{" "}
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
                  <Disclosure label={tr("m250")} open={!allocationReady}>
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
                  </Disclosure>
                </section>
                <RecordedRepayments data={data} onAdd={onAdd} />
                <CreditReconciliation data={data} />
                <section className="panel">
                  <h2>{tr("m255")}</h2>
                  <button
                    aria-expanded={logOpen}
                    aria-controls="credit-operation-history"
                    onClick={() => setLogOpen((v) => !v)}
                  >
                    {tr(logOpen ? "paHideLog" : "paShowLog")}
                    {repaymentState ? ` · ${repaymentState.record_count}` : ""}
                  </button>
                  {logOpen && (
                    <div id="credit-operation-history">
                      {allocationReady && (
                        <div className="history-controls">
                          <label>
                            {tr("paSort")}
                            <select
                              aria-label={tr("paSort")}
                              value={sort}
                              onChange={(e) => {
                                setSort(e.target.value);
                                setOffset(0);
                              }}
                            >
                              <option value="effective">
                                {tr("paEffective")}
                              </option>
                              <option value="recorded">
                                {tr("paRecorded")}
                              </option>
                            </select>
                          </label>
                          <label>
                            {tr("paFilter")}
                            <select
                              aria-label={tr("paFilter")}
                              value={filter}
                              onChange={(e) => {
                                setFilter(e.target.value);
                                setOffset(0);
                              }}
                            >
                              {[
                                "all",
                                "purchase",
                                "repayment",
                                "refund",
                                "correction",
                              ].map((k) => (
                                <option key={k} value={k}>
                                  {k === "all" ? tr("paAll") : names[k]}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      )}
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
                              {enhanced &&
                                (e as ReliableCreditEvent).category && (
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
                                (BigInt(
                                  (e as ReliableCreditEvent).refunded_minor,
                                ) > 0n ||
                                  BigInt(
                                    (e as ReliableCreditEvent).paid_minor,
                                  ) > 0n) && (
                                  <div className="chips">
                                    {BigInt(
                                      (e as ReliableCreditEvent).refunded_minor,
                                    ) > 0n && (
                                      <>
                                        <span className="badge">
                                          {tr(
                                            BigInt(
                                              (e as ReliableCreditEvent)
                                                .net_minor,
                                            ) === 0n
                                              ? "ccFullyRefunded"
                                              : "ccPartiallyRefunded",
                                          )}
                                          :{" "}
                                          {M(
                                            (e as ReliableCreditEvent)
                                              .refunded_minor,
                                          )}
                                        </span>
                                        <small>
                                          {tr("ccNetTotal")}:{" "}
                                          {M(
                                            (e as ReliableCreditEvent)
                                              .net_minor,
                                          )}
                                        </small>
                                      </>
                                    )}
                                    {BigInt(
                                      (e as ReliableCreditEvent).paid_minor,
                                    ) > 0n && (
                                      <span className="badge">
                                        {tr("ccAllocatedPayment")}:{" "}
                                        {M(
                                          (e as ReliableCreditEvent).paid_minor,
                                        )}
                                      </span>
                                    )}
                                  </div>
                                )}
                              <p>
                                {names[e.kind]} · {M(e.amount_minor)}
                                {e.cancelled ? tr("m256") : ""}
                              </p>
                              <small>
                                {tr("opDate")}: {formatDate(e.event_date)}
                              </small>
                              <small>
                                {tr("paRecorded")}:{" "}
                                {formatRecordedTime(e.created_at)}
                              </small>
                              {e.updated_at && (
                                <small>
                                  {tr("paUpdated")}:{" "}
                                  {formatRecordedTime(e.updated_at)}
                                </small>
                              )}
                              {e.purchase_date && (
                                <small>
                                  {tr("paOriginal")}:{" "}
                                  {formatDate(e.purchase_date)}
                                </small>
                              )}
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
                              <Disclosure label={tr("ccMoreActions")}>
                                <div className="row-actions">
                                  {["purchase", "installment"].includes(
                                    e.kind,
                                  ) && (
                                    <>
                                      <button
                                        onClick={() =>
                                          onAdd({
                                            type: "credit_refund",
                                            event: e,
                                          })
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
                                      {["installment", "opening"].includes(
                                        e.kind,
                                      ) && (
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
                                            onAdd({
                                              type: "credit_stop",
                                              event: e,
                                            })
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
                                        ["purchase", "installment"].includes(
                                          e.kind,
                                        )
                                          ? () => {
                                              if (window.confirm(tr("m257")))
                                                void command.run(
                                                  "credit_plan_stop",
                                                  {
                                                    event_id: e.id,
                                                    month: data.month,
                                                  },
                                                );
                                            }
                                          : undefined
                                      }
                                      stopLabel={tr("m258")}
                                    />
                                  )}
                                </div>
                              </Disclosure>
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
                          disabled={
                            repaymentState
                              ? offset + 50 >= repaymentState.record_count
                              : visibleEvents.length < 50
                          }
                          onClick={() => setOffset((n) => n + 50)}
                        >
                          {tr("m261")}
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              </Disclosure>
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

/** What was paid against this due, and what is left of the whole purchase. */
function PurchaseProgress({
  due,
  purchaseRemaining,
}: {
  due: RepaymentTarget;
  purchaseRemaining: bigint;
}) {
  const paid = BigInt(due.paid_minor),
    gross = BigInt(due.gross_minor),
    remaining = BigInt(due.remaining_minor);
  const showPurchase = due.periods > 1 && purchaseRemaining !== remaining;
  if (paid <= 0n && !showPurchase) return null;
  const percent =
    gross > 0n ? Number((paid * 100n) / gross) : remaining === 0n ? 100 : 0;
  return (
    <div className="purchase-progress" data-testid="purchase-progress">
      {paid > 0n && (
        <>
          <div
            className="progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-label={tr("paPaidOf")}
          >
            <span style={{ inlineSize: `${Math.min(percent, 100)}%` }} />
          </div>
          <small>
            {tr("paPaidOf")}: <b>{M(due.paid_minor)}</b> / {M(due.gross_minor)}
            {remaining > 0n && (
              <>
                {" · "}
                {tr("paLeft")}: <b>{M(due.remaining_minor)}</b>
              </>
            )}
          </small>
        </>
      )}
      {showPurchase && (
        <small>
          {tr("paPurchaseLeft")}: <b>{M(purchaseRemaining.toString())}</b>
        </small>
      )}
    </div>
  );
}
