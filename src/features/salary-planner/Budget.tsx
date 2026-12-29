import { UnpaidFirstList } from "../../components/ui/UnpaidFirstList";
import { ItemNotes } from "../../components/ui/ItemNotes";
import { Icon } from "../../components/ui/Icon";
import { t as tr, formatNumber, formatDate } from "../../lib/i18n";
import { useCommand } from "../../hooks/useRows";
import { ErrorMessage } from "../../components/ui/State";
import { ManagementActions, RecordActions, PaymentList } from "./RecordActions";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase/client";
import type { SalarySnapshot, SmartIntent, PaidRow } from "./model";
import { displayMoney as M, methodName } from "./model";
import { lastPaymentDate } from "../../lib/financial/recorded-order";
import { Empty } from "../../components/ui/State";
import { looksLikeCardRepayment } from "../../lib/financial/card-repayment-hint";
export function Budget({
  data,
  onAdd,
  onReverse,
  onMonth,
  onDone,
  month,
}: {
  data: SalarySnapshot;
  onAdd: (i: SmartIntent) => void;
  onReverse: (p: PaidRow) => void;
  onMonth: (m: string) => void;
  onDone: () => Promise<void>;
  month: string;
}) {
  const command = useCommand("salary_command", onDone);
  const [view, setView] = useState("required");
  // The monthly snapshot only carries due dates; the purchase date is on the event.
  const [purchased, setPurchased] = useState<Record<string, string>>({});
  useEffect(() => {
    const ids = [...new Set(data.credit_dues.flatMap((d) => d.event_id ?? []))];
    if (!ids.length) return;
    let live = true;
    void supabase!
      .from("credit_events")
      .select("*")
      .in("id", ids)
      .then((r) => {
        if (live && r.data)
          setPurchased(
            Object.fromEntries(
              r.data.map((e) => [e.id, e.purchase_date ?? e.event_date]),
            ),
          );
      });
    return () => {
      live = false;
    };
  }, [data]);
  const allItems = data.items.filter((i) => i.kind !== "income");
  type Row =
    | { kind: "item"; value: SalarySnapshot["items"][number] }
    | {
        kind: "legacy";
        value: NonNullable<SalarySnapshot["legacy_schedules"]>[number];
      }
    | { kind: "credit"; value: SalarySnapshot["credit_dues"][number] };
  const rows: Row[] = [
    ...allItems.map((value) => ({ kind: "item" as const, value })),
    ...(data.legacy_schedules ?? [])
      .filter((s) => s.direction === "pay")
      .map((value) => ({ kind: "legacy" as const, value })),
    ...data.credit_dues.map((value) => ({ kind: "credit" as const, value })),
  ];
  const rowId = (row: Row) =>
    row.kind +
    ":" +
    (row.kind === "item"
      ? row.value.series_id
      : row.kind === "legacy"
        ? row.value.id
        : (row.value.id ??
          `${row.value.card_id}:${row.value.title}:${row.value.due_date}`));
  const paidOn = (r: Row) =>
    r.kind === "item"
      ? lastPaymentDate(data.payments, r.value.series_id)
      : undefined;
  const purchasedOn = (r: Row) =>
    r.kind === "credit" && r.value.event_id
      ? purchased[r.value.event_id]
      : undefined;
  const isInactive = (r: Row) =>
    r.kind === "item" &&
    (!!r.value.cancelled ||
      (!!r.value.closed && BigInt(r.value.remaining_minor) > 0n));
  const pending = rows.filter(
    (r) => !isInactive(r) && BigInt(r.value.remaining_minor) > 0n,
  );
  const renderItem = (item: SalarySnapshot["items"][number]) => (
    <article className="budget-tile" key={item.series_id}>
      <div className="item-emoji">
        <Icon name={item.emoji} />
      </div>
      <div className="grow">
        <div className="section-head">
          <h2>{item.title}</h2>
          <strong>
            {M(
              BigInt(item.remaining_minor) > 0n
                ? item.remaining_minor
                : item.amount_minor,
            )}
          </strong>
        </div>
        <ItemNotes entity="salary_rule" id={item.series_id} />
        {looksLikeCardRepayment(item, data) && (
          <p className="notice budget-warning" role="note">
            {tr("bgCardRepaymentWarning")}
          </p>
        )}
        <p className="tile-meta">
          <span className="badge">
            {item.cancelled
              ? tr("m204")
              : BigInt(item.remaining_minor) > 0n
                ? tr(BigInt(item.settled_minor) > 0n ? "paPartial" : "paUnpaid")
                : tr("m195")}
          </span>{" "}
          {tr("paDue")}: {formatDate(item.due_date)} ·{" "}
          {methodName(item.method, item.payment_channel)} ·{" "}
          {item.recurring ? tr("m196") : tr("m197")}
        </p>
        {lastPaymentDate(data.payments, item.series_id) && (
          <small className="operation-date">
            {tr("opPaid")}:{" "}
            {formatDate(lastPaymentDate(data.payments, item.series_id))}
          </small>
        )}
        {BigInt(item.settled_minor) > 0n &&
          BigInt(item.remaining_minor) > 0n && (
            <small>
              {tr("paRemaining")}: {M(item.remaining_minor)}
            </small>
          )}
        <div className="row-actions">
          {BigInt(item.remaining_minor) > 0n && !item.cancelled ? (
            <button
              className="primary small-button"
              onClick={() => onAdd({ type: "pay", item })}
            >
              {item.kind === "income" ? tr("m202") : tr("m203")}
            </button>
          ) : (
            <span className="badge">
              {item.cancelled ? tr("m204") : tr("m195")}
            </span>
          )}
          <RecordActions
            item={item}
            month={month}
            onAdd={onAdd}
            onDone={onDone}
          />
        </div>
      </div>
    </article>
  );
  const renderLegacy = (
    s: NonNullable<SalarySnapshot["legacy_schedules"]>[number],
  ) => (
    <article className="budget-tile" key={s.id}>
      <div className="item-emoji">
        <Icon name="budget" />
      </div>
      <div className="grow">
        <h2>{s.title}</h2>
        {s.obligation_id && (
          <ItemNotes entity="obligation" id={s.obligation_id} />
        )}
        <ItemNotes entity="schedule" id={s.id} allowEmpty />
        <p>
          {formatDate(s.due_date)} {tr("m206")}
        </p>
        <strong>
          {M(
            BigInt(s.remaining_minor) > 0n ? s.remaining_minor : s.amount_minor,
          )}
        </strong>
        {BigInt(s.remaining_minor) > 0n && (
          <>
            <LegacyMethod
              obligationId={s.obligation_id!}
              month={month}
              channel={s.payment_channel ?? "bank"}
              onDone={onDone}
            />
            <ManagementActions
              busy={command.busy}
              onEdit={() => {
                const contract = data.legacy_contracts?.find(
                  (c) => c.id === s.obligation_id,
                );
                if (contract) onAdd({ type: "legacy_contract_edit", contract });
              }}
              onDelete={() => {
                if (window.confirm(tr("m207")))
                  void command.run("legacy_due_cancel", {
                    schedule_id: s.id,
                  });
              }}
              onCancel={() => {
                if (window.confirm(tr("m208")))
                  void command.run("legacy_due_cancel", {
                    schedule_id: s.id,
                  });
              }}
              onStop={() => {
                if (window.confirm(tr("m209")))
                  void command.run("legacy_contract_stop", {
                    id: s.obligation_id,
                    month: month + "-01",
                  });
              }}
              stopLabel={tr("m210")}
            />
            <button
              onClick={() => onAdd({ type: "legacy_settle", schedule: s })}
            >
              {tr("m211")}
            </button>
          </>
        )}
      </div>
    </article>
  );
  const renderCredit = (d: SalarySnapshot["credit_dues"][number]) => (
    <article
      className="budget-tile"
      key={d.id ?? `${d.card_id}:${d.title}:${d.due_date}`}
    >
      <div className="item-emoji">
        <Icon name="card" />
      </div>
      <div className="grow">
        <h2>{d.title}</h2>
        <ItemNotes
          entity={d.series_id ? "salary_rule" : "credit_event"}
          id={d.series_id ?? d.event_id!}
          month={d.plan_month?.slice(0, 7)}
        />
        {d.event_id && purchased[d.event_id] && (
          <small className="operation-date">
            {tr("opDate")}: {formatDate(purchased[d.event_id])}
          </small>
        )}
        <p>
          {tr("paDue")}: {formatDate(d.due_date)} {tr("m212")}{" "}
          {d.source === "planned" ? tr("m213") : ""}
        </p>
        <strong>
          {M(
            BigInt(d.remaining_minor) > 0n ? d.remaining_minor : d.gross_minor,
          )}
        </strong>
        {BigInt(d.remaining_minor) > 0n &&
          (d.source === "planned" ? (
            <button onClick={() => onMonth(d.plan_month!.slice(0, 7))}>
              {tr("m214")}
            </button>
          ) : (
            <button
              onClick={() =>
                onAdd({
                  type:
                    data.repayment_version === 14
                      ? "credit_allocate"
                      : "credit_repay",
                  accountId: d.card_id,
                  dueIds: d.source === "posted" && d.id ? [d.id] : undefined,
                })
              }
            >
              {tr("m215")}
            </button>
          ))}
      </div>
    </article>
  );
  return (
    <>
      {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
      <div className="section-intro">
        <div>
          <h1>{tr("m190")}</h1>
        </div>
        <button onClick={() => onAdd({ type: "obligation" })}>
          {tr("m192")}
        </button>
      </div>
      <div className="segmented" aria-label={tr("m193")}>
        <button
          aria-pressed={view === "required"}
          onClick={() => setView("required")}
        >
          {tr("m194")}
          <span>{formatNumber(pending.length)}</span>
        </button>
        <button aria-pressed={view === "paid"} onClick={() => setView("paid")}>
          {tr("m216")}
        </button>
      </div>
      {view === "required" ? (
        <>
          {rows.length ? (
            <UnpaidFirstList
              items={rows}
              remaining={(r) => r.value.remaining_minor}
              date={(r) => r.value.due_date}
              id={rowId}
              inactive={isInactive}
              settled={paidOn}
              operation={purchasedOn}
              renderItem={(r) =>
                r.kind === "item"
                  ? renderItem(r.value)
                  : r.kind === "legacy"
                    ? renderLegacy(r.value)
                    : renderCredit(r.value)
              }
            />
          ) : (
            <Empty>{tr("m205")}</Empty>
          )}
        </>
      ) : (
        <section className="panel">
          <h2>{tr("m216")}</h2>
          <PaymentList
            payments={data.payments.filter((p) => !p.income)}
            onAdd={onAdd}
            onReverse={onReverse}
          />
        </section>
      )}
    </>
  );
}

function LegacyMethod({
  obligationId,
  month,
  channel,
  onDone,
}: {
  obligationId: string;
  month: string;
  channel: string;
  onDone: () => Promise<void>;
}) {
  const command = useCommand("salary_command", onDone);
  const [value, setValue] = useState(channel);
  const [scope, setScope] = useState("month");
  return (
    <div className="legacy-method">
      <label>
        {tr("m381")}
        <select
          aria-label={tr("m381")}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        >
          {value === "bank" && (
            <option value="bank">
              {tr("legacyChannel")}: {tr("bank")}
            </option>
          )}
          {(["cash", "debit"] as const).map((c) => (
            <option value={c} key={c}>
              {tr(c)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {tr("m359")}
        <select
          aria-label={tr("m359")}
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="month">{tr("m360")}</option>
          <option value="forward">{tr("m361")}</option>
        </select>
      </label>
      <button
        disabled={command.busy}
        onClick={() =>
          void command.run("legacy_payment_channel", {
            obligation_id: obligationId,
            month: month + "-01",
            payment_channel: value,
            scope,
          })
        }
      >
        {tr("m561")}
      </button>
      {command.error && <ErrorMessage>{command.error}</ErrorMessage>}
    </div>
  );
}
