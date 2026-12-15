import { Disclosure } from "../../components/ui/Disclosure";
import { creditError } from "../../lib/financial/creditErrors";
import { RecurringImpact, type RecurringImpactData } from "./RecurringImpact";
import { iconCategories } from "../../lib/financial/icons";
import { FinancialIconPicker } from "../../components/ui/FinancialIconPicker";
import { iconId } from "../../lib/financial/icons";
import { obligationTemplates, templateIcon } from "./templates";
import { likelyDuplicates } from "../../lib/financial/duplicates";
import { supabase } from "../../lib/supabase/client";
import { getLanguage } from "../../lib/i18n";
import {
  CalendarField,
  monthlyDate,
  monthDistance,
} from "../../components/ui/CalendarField";
import { PurchaseRepaymentForm } from "./PurchaseRepaymentForm";
import { CreditWorkflowForm } from "./CreditWorkflowForm";
import {
  NotesField,
  NotesEditor,
  useNotes,
} from "../../components/ui/ItemNotes";
import type { NoteTarget } from "../../lib/financial/notes";
import { Icon } from "../../components/ui/Icon";
import { defaultPaymentChannel } from "../../lib/financial/preferences";
import { t as tr, formatDate } from "../../lib/i18n";
import { useEffect, useRef, useState } from "react";
import type { Account } from "../../types";
import { useCommand } from "../../hooks/useRows";
import { parseMoney } from "../../lib/financial/money";
import { cairoDate } from "../../lib/financial/dates";
import { TransactionForm } from "../transactions/TransactionForm";
import {
  displayMoney as M,
  methodName,
  type SalarySnapshot,
  type SmartIntent,
} from "./model";
const toInput = (n: string | number | undefined) => {
  const v = BigInt(n ?? 0);
  return `${v / 100n}.${String(v % 100n).padStart(2, "0")}`;
};

export function SmartAdd({
  intent,
  month,
  data,
  accounts,
  onDone,
  onClose,
}: {
  intent: SmartIntent;
  month: string;
  data: SalarySnapshot;
  accounts: Account[];
  onDone: () => Promise<void>;
  onClose: () => void;
}) {
  const notesContext = useNotes();
  const [recurringPreview, setRecurringPreview] =
    useState<RecurringImpactData | null>(null);
  const [recurringSignature, setRecurringSignature] = useState("");
  const recurring = useCommand("recurring_edit_command", async () => {
    try {
      await onDone();
    } finally {
      onClose();
    }
  });
  const [duplicateSignature, setDuplicateSignature] = useState("");
  const [duplicateApproved, setDuplicateApproved] = useState(false);
  const [template, setTemplate] = useState("");
  const [validating, setValidating] = useState(false);
  const validationFlight = useRef(false);
  const lastAttempt = useRef("");
  const operations = [
    ...(intent.event?.kind === "cash_advance"
      ? [["credit_advance", tr("legacyRecords") + " · " + tr("m329")]]
      : []),
    ["salary", tr("m322")],
    ["income", tr("m323")],
    ["obligation", tr("m324")],
    ["contribution", tr("m325")],
    ["optional", tr("m326")],
    ["credit_purchase", tr("m327")],
    ["credit_installment", tr("m328")],
    ...(data.repayment_version === 14
      ? [["credit_allocate", tr("paTitle")]]
      : []),
    ["credit_repay", tr(data.repayment_version === 14 ? "paAdvanced" : "m330")],
    ["credit_opening", tr("m331")],
    ["credit_configure", tr("m332")],
    ["wish_create", tr("m333")],
  ];

  function applyTemplate(id: string, form: HTMLFormElement) {
    const selected = obligationTemplates.find((t) => t.id === id);
    setTemplate(id);
    if (!selected) return;

    if (selected.id === "repayment" || selected.id === "installment") {
      setType(
        data.profiles.length
          ? selected.id === "repayment"
            ? "credit_repay"
            : "credit_installment"
          : "credit_configure",
      );
      setChannel("debit");
      return;
    }
    (form.elements.namedItem("title") as HTMLInputElement).value =
      selected[getLanguage()];
    const recurring = form.elements.namedItem(
      "recurring",
    ) as HTMLInputElement | null;
    if (recurring) recurring.checked = selected.recurring;
    setMethod("cash");
    setChannel(selected.channel);
    setEmoji(templateIcon(selected.id));
    setDuplicateSignature("");
    setDuplicateApproved(false);
  }
  const [channel, setChannel] = useState(
    ["pay", "payment_edit", "legacy_settle"].includes(intent.type)
      ? intent.payment?.payment_channel === "cash" ||
        intent.item?.payment_channel === "cash"
        ? "cash"
        : "debit"
      : ((intent.type === "legacy_settle"
          ? (intent.schedule?.payment_channel ?? "debit")
          : undefined) ??
          intent.payment?.payment_channel ??
          intent.item?.payment_channel ??
          intent.wish?.payment_channel ??
          defaultPaymentChannel()),
  );
  const [legacyId, setLegacyId] = useState(""),
    [existingEvent, setExistingEvent] = useState(""),
    [existingIncome, setExistingIncome] = useState("");
  const [type, setType] = useState(intent.type),
    [method, setMethod] = useState(
      intent.item?.method ?? intent.wish?.method ?? "cash",
    ),
    [emoji, setEmoji] = useState(
      intent.item?.emoji ??
        intent.wish?.emoji ??
        iconId(
          intent.type === "salary" || intent.type === "income"
            ? "circle-dollar-sign"
            : intent.type === "wish_create"
              ? "shopping-bag"
              : "receipt",
        ),
    ),
    [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const contract = intent.contract;
  const profile = intent.profile,
    evt = intent.event,
    item = intent.item,
    wish = intent.wish;
  const [cardId, setCardId] = useState(
    profile?.card_id ??
      evt?.card_id ??
      intent.accountId ??
      item?.card_id ??
      wish?.card_id ??
      data.profiles[0]?.card_id ??
      "",
  );
  useEffect(() => {
    if (!cardId && data.profiles.length) setCardId(data.profiles[0].card_id);
  }, [cardId, data.profiles]);
  useEffect(() => {
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  const command = useCommand("salary_command", async () => {
      try {
        await onDone();
      } finally {
        onClose();
      }
    }),
    legacy = useCommand("obligation_command", async () => {
      try {
        await onDone();
      } finally {
        onClose();
      }
    });
  const [creditBusy, setCreditBusy] = useState(false);
  const busy =
    command.busy || legacy.busy || creditBusy || validating || recurring.busy;
  const isRule = [
      "salary",
      "income",
      "obligation",
      "contribution",
      "optional",
      "item_edit",
    ].includes(type),
    isWish = ["wish_create", "wish_edit"].includes(type);
  const kind =
    type === "item_edit"
      ? item!.kind
      : type === "salary" || type === "income"
        ? "income"
        : type === "optional"
          ? "optional"
          : "obligation";
  const cash = accounts.filter((a) => a.kind !== "credit_card");
  const isRecurringEdit =
    type === "item_edit" &&
    item?.kind !== "income" &&
    !!(item?.recurring || item?.recurring_series);
  const isPay = type === "pay",
    incomePay = isPay && item?.kind === "income";
  const isCredit = type.startsWith("credit_");
  const showAmount =
    type !== "credit_cancel" &&
    type !== "credit_configure" &&
    type !== "account" &&
    !(type === "pay" && !incomePay && channel === "split");
  const amountDefault =
    type === "item_edit" && (item?.cancelled || isRecurringEdit)
      ? (item.planned_minor ?? item.original_amount_minor ?? item.amount_minor)
      : intent.correctionAmount !== undefined
        ? intent.correctionAmount
        : type === "journal_edit"
          ? intent.transaction?.amount_minor
          : type === "legacy_contract_edit"
            ? contract?.amount_minor
            : type === "payment_edit"
              ? intent.payment?.amount_minor
              : type === "credit_advance" && evt
                ? evt.amount_minor - evt.fee_minor
                : type === "buffer"
                  ? data.buffer_minor
                  : isPay
                    ? item?.remaining_minor
                    : profile
                      ? profile.limit_minor
                      : (evt?.amount_minor ??
                        wish?.amount_minor ??
                        item?.amount_minor);
  const selectCash = (
    label = tr("m335"),
    name = "account_id",
    choices = cash,
  ) => (
    <label>
      {label}
      <select
        aria-label={label}
        name={name}
        defaultValue={
          name === "destination_id"
            ? (intent.transaction?.destination_id ?? undefined)
            : (intent.payment?.account_id ??
              (intent.transaction?.kind === "income"
                ? intent.transaction.destination_id
                : intent.transaction?.source_id) ??
              undefined)
        }
        required
      >
        {choices.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
  const selectCard = (
    <label>
      {tr("m336")}
      <select
        aria-label={tr("m336")}
        name="card_id"
        value={cardId}
        onChange={(e) => setCardId(e.target.value)}
        required
      >
        <option value="" disabled>
          {tr("m337")}
        </option>
        {data.profiles.map((p) => (
          <option key={p.card_id} value={p.card_id}>
            {p.name} {tr("m338")} {M(p.available_minor)}
          </option>
        ))}
      </select>
    </label>
  );
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (validationFlight.current) return;
    validationFlight.current = true;
    setValidating(true);
    setError("");
    try {
      if (
        (intent.deleting ||
          type === "credit_cancel" ||
          ["payment_edit", "journal_edit", "legacy_contract_edit"].includes(
            type,
          ) ||
          (evt && ["credit_repay", "credit_advance"].includes(type)) ||
          evt?.kind === "refund") &&
        !window.confirm(tr("m339"))
      )
        return;
      const form: Record<string, unknown> = Object.fromEntries(f.entries());
      delete form.amount;
      if (
        data.planner_version === 12 &&
        ["pay", "payment_edit", "legacy_settle"].includes(type)
      ) {
        form.planner = true;
        form.payment_channel = channel === "cash" ? "cash" : "debit";
      }
      form.month = String(f.get("month") || month) + "-01";
      if (showAmount)
        form.amount_minor = parseMoney(String(f.get("amount") ?? "0"));
      let action = type;
      if (type === "journal_edit") form.id = intent.transaction!.id;
      if (type === "legacy_contract_edit") form.id = contract!.id;
      if (type === "payment_edit") {
        if (intent.payment?.source !== "credit") form.payment_channel = channel;
        form.id = intent.payment!.id;
        form.source = intent.payment!.source;
        form.transaction_id = intent.payment!.transaction_id;
      }
      if (isRule) {
        action = type === "item_edit" ? "item_edit" : "item_create";
        form.kind = kind;
        form.income_type =
          type === "salary"
            ? "salary"
            : type === "income"
              ? String(f.get("income_type") || "additional")
              : (item?.income_type ?? "additional");
        form.essential =
          kind !== "optional" && f.get("essential") !== "optional";
        form.recurring =
          type === "salary" ||
          type === "contribution" ||
          f.get("recurring") === "on";
        form.emoji = emoji;
        form.method = kind === "income" ? "cash" : method;
        form.card_id = method === "cash" || kind === "income" ? null : cardId;
        form.periods = method === "credit" ? Number(f.get("periods") || 1) : 1;
        const chosenDate = String(f.get("due_date"));
        form.month = chosenDate.slice(0, 7) + "-01";
        if (isRecurringEdit) {
          const selected = item?.month?.slice(0, 7) ?? month;
          if (chosenDate.slice(0, 7) !== selected)
            throw new Error(tr("rsDueMonth"));
          form.month = selected + "-01";
          form.category = String(f.get("category") ?? "") || null;
        }
        form.due_day = Number(
          f.get("due_date_nominal_day") || chosenDate.slice(8, 10),
        );
        if (type === "item_edit") form.series_id = item!.series_id;
        if (type === "salary" && f.get("existing_income")) {
          action = "item_edit";
          form.series_id = f.get("existing_income");
          form.scope = "forward";
        }
      }
      if (isWish) {
        form.emoji = emoji;
        form.method = method;
        form.card_id = method === "cash" ? null : cardId;
        form.periods = method === "credit" ? Number(f.get("periods") || 1) : 1;
        if (type === "wish_edit") form.id = wish!.id;
      }
      if (isPay) {
        form.series_id = item!.series_id;
        form.first_due = String(f.get("first_due") || "") || null;
        form.date = String(f.get("date") || cairoDate());
        if (existingEvent) form.existing_event_id = existingEvent;
      }
      if ((isRule && kind !== "income") || isWish) {
        form.payment_channel = method === "cash" ? channel : null;
        form.cash_share_minor =
          method === "cash" && channel === "split"
            ? parseMoney(String(f.get("cash_share") || "0"))
            : 0;
      }
      if (isPay && item?.method === "cash" && !incomePay) {
        if (channel === "split") {
          action = "pay_split";
          form.parts = [
            {
              payment_channel: "cash",
              amount_minor: parseMoney(String(f.get("cash_part"))),
              account_id: f.get("cash_account"),
            },
            {
              payment_channel: "debit",
              amount_minor: parseMoney(String(f.get("debit_part"))),
              account_id: f.get("bank_account"),
            },
          ];
        } else form.payment_channel = channel;
      }
      if (type === "withdrawal") {
        form.title = tr("withdrawal");
        form.source_id = f.get("source_id");
        form.destination_id = f.get("destination_id");
      }
      if (isCredit) {
        form.card_id = cardId || null;
        form.periods = Number(f.get("periods") || 1);
        if (evt) form.event_id = evt.id;
        form.first_due = String(f.get("first_due") || "") || null;
        if (type === "credit_correct")
          form.from_month = String(f.get("from_month") || month) + "-01";
        if (type === "credit_repay")
          form.allow_credit = f.get("allow_credit") === "on";
      }
      if (type === "credit_configure") {
        form.card_id = profile?.card_id ?? intent.accountId ?? null;
        form.limit_minor = parseMoney(String(f.get("limit")));
        form.available_minor = profile
          ? 0
          : parseMoney(String(f.get("available")));
        const close = String(f.get("statement_date")),
          due = String(f.get("payment_due_date"));
        if (due < close) throw new Error(tr("ccDueError"));
        form.statement_day = Number(
          f.get("statement_date_nominal_day") || close.slice(8, 10),
        );
        form.due_day = Number(
          f.get("payment_due_date_nominal_day") || due.slice(8, 10),
        );
        form.due_offset = monthDistance(close, due);
        form.advance_fee_minor = parseMoney(
          String(f.get("advance_fee") || "0"),
        );
        form.advance_interest_minor = parseMoney(
          String(f.get("advance_interest") || "0"),
        );
        form.advance_fee_bps = parseMoney(
          String(f.get("advance_percent") || "0"),
        );
      }
      if (type === "credit_advance") {
        if (f.get("fee")) form.fee_minor = parseMoney(String(f.get("fee")));
        if (f.get("interest"))
          form.interest_minor = parseMoney(String(f.get("interest")));
      }
      if (type === "legacy_settle") {
        await command.run("legacy_pay", {
          ...form,
          schedule_id: intent.schedule!.id,
        });
        return;
      }
      if (
        evt &&
        (["credit_repay", "credit_advance"].includes(type) ||
          (type === "credit_refund" && evt.kind === "refund"))
      )
        action = "credit_event_replace";
      if (isRecurringEdit) {
        recurring.setError("");
        if (data.recurring_edit_version !== 13) {
          setError(tr("rsMigration"));
          return;
        }
        const signature = JSON.stringify(form);
        if (!recurringPreview || recurringSignature !== signature) {
          const response = await supabase!.rpc("recurring_edit_preview", {
            p_data: form,
          });
          if (response.error) {
            setError(
              creditError(response.error.message, response.error.code) ??
                tr("rsInvalid"),
            );
            return;
          }
          setRecurringPreview(response.data as RecurringImpactData);
          setRecurringSignature(signature);
          return;
        }
        await recurring.run("edit", {
          ...form,
          expected: recurringPreview.token,
        });
        return;
      }
      let duplicates = false;
      if (isRule && !item?.cancelled) {
        const latest = await supabase!.rpc("salary_snapshot", {
          p_month: String(form.month),
        });
        if (latest.error) {
          setError(tr("duplicateCheckUnavailable"));
        } // Advisory only; the command still owns validation.
        const rows = (
          (latest.data as SalarySnapshot | null)?.items ?? data.items
        ).filter((i) => i.kind === kind);
        duplicates =
          likelyDuplicates(
            {
              id: item?.series_id ?? "",
              title: String(form.title),
              amount_minor: String(form.amount_minor),
              month: String(form.month),
              recurring: !!form.recurring,
            },
            rows.map((i) => ({
              id: i.series_id,
              title: i.title,
              amount_minor:
                i.planned_minor ?? i.original_amount_minor ?? i.amount_minor,
              month: i.month,
              recurring: i.recurring,
              cancelled: i.cancelled,
            })),
          ).length > 0;
      } else if (isWish) {
        const latest = await supabase!
          .from("salary_wishlist")
          .select(
            "id,title,amount_minor,deleted_at,cancelled_at,approved_month",
          );
        if (latest.error) setError(tr("duplicateCheckUnavailable"));
        duplicates =
          likelyDuplicates(
            {
              id: wish?.id ?? "",
              title: String(form.title),
              amount_minor: String(form.amount_minor),
              month: String(form.month),
            },
            (latest.data ?? []).map((w) => ({
              id: w.id,
              title: w.title,
              amount_minor: w.amount_minor,
              month: w.approved_month ?? String(form.month),
              cancelled: !!(w.deleted_at || w.cancelled_at),
            })),
          ).length > 0;
      } else if (type === "credit_configure" && !profile && !intent.accountId) {
        duplicates = data.profiles.some(
          (p) =>
            p.name.trim().toLocaleLowerCase() ===
              String(form.name).trim().toLocaleLowerCase() &&
            String(p.limit_minor) === String(form.limit_minor),
        );
      }
      const signature = JSON.stringify(form);
      if (
        duplicates &&
        lastAttempt.current !== signature &&
        !(duplicateSignature === signature && duplicateApproved)
      ) {
        setDuplicateSignature(signature);
        setDuplicateApproved(false);
        return;
      }
      lastAttempt.current = signature;
      await command.run(action, form);
    } catch (e) {
      setError(
        e instanceof Error &&
          [tr("m597"), tr("m598"), tr("ccDueError"), tr("rsDueMonth")].includes(
            e.message,
          )
          ? e.message
          : tr("m340"),
      );
    } finally {
      validationFlight.current = false;
      setValidating(false);
    }
  }
  const heading =
    type === "credit_allocate"
      ? tr("paTitle")
      : type === "credit_statement"
        ? tr("ccRecordStatement")
        : type === "credit_details"
          ? tr("ccDetails")
          : type === "credit_reschedule"
            ? tr("ccReschedule")
            : type === "journal_edit"
              ? tr("m341")
              : type === "legacy_contract_edit"
                ? tr("m342")
                : type === "payment_edit"
                  ? tr("m343")
                  : type === "pay"
                    ? incomePay
                      ? tr("m344")
                      : tr("m345")
                    : type === "item_edit"
                      ? tr("m346")
                      : type === "credit_refund"
                        ? tr("m347")
                        : type === "credit_correct"
                          ? tr("m348")
                          : type === "credit_cancel"
                            ? tr("m349")
                            : type === "buffer"
                              ? tr("m128")
                              : type === "legacy_settle"
                                ? tr("m350")
                                : tr("m026");
  if (intent.type === "notes_edit" && intent.noteTarget)
    return (
      <NotesEditor
        target={intent.noteTarget}
        onDone={onDone}
        onClose={onClose}
      />
    );
  const noteTarget: NoteTarget | undefined =
    item && type === "item_edit"
      ? { entity: "salary_rule", id: item.series_id }
      : wish
        ? { entity: "wishlist", id: wish.id }
        : evt
          ? { entity: "credit_event", id: evt.id }
          : profile
            ? { entity: "account", id: profile.card_id }
            : intent.transaction
              ? { entity: "transaction", id: intent.transaction.id }
              : contract
                ? { entity: "obligation", id: contract.id }
                : intent.payment
                  ? {
                      entity:
                        intent.payment.source === "credit"
                          ? "credit_event"
                          : intent.payment.source === "legacy"
                            ? "transaction"
                            : "payment",
                      id:
                        intent.payment.source === "legacy"
                          ? intent.payment.transaction_id!
                          : intent.payment.id,
                    }
                  : existingIncome
                    ? { entity: "salary_rule", id: existingIncome }
                    : type === "buffer" && notesContext.userId
                      ? { entity: "buffer", id: notesContext.userId }
                      : intent.accountId && type === "credit_configure"
                        ? { entity: "account", id: intent.accountId }
                        : undefined;
  return (
    <dialog
      ref={dialog}
      className="smart-dialog"
      aria-labelledby="smart-heading"
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current && !busy) onClose();
      }}
    >
      <div className="sheet-handle" />
      <div className="section-head">
        <div>
          <h2 id="smart-heading">{heading}</h2>
        </div>
        <button
          className="quiet"
          aria-label={tr("m351")}
          disabled={busy}
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      {!profile &&
        !evt &&
        ![
          "pay",
          "item_edit",
          "buffer",
          "legacy_settle",
          "credit_refund",
          "credit_correct",
          "credit_cancel",
          "credit_statement",
          "credit_details",
          "credit_reschedule",
          "wish_edit",
          "transaction",
          "payment_edit",
          "journal_edit",
          "legacy_contract_edit",
        ].includes(type) && (
          <>
            <div
              className="quick-types"
              role="group"
              aria-label={tr("qtGroup")}
            >
              {(
                [
                  ["obligation", "qtObligation"],
                  ["income", "qtIncome"],
                  ...(data.profiles.length
                    ? [
                        ["credit_purchase", "qtCreditPurchase"],
                        [
                          data.repayment_version === 14
                            ? "credit_allocate"
                            : "credit_repay",
                          "qtCardRepay",
                        ],
                      ]
                    : []),
                ] as [string, Parameters<typeof tr>[0]][]
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={type === v}
                  className={type === v ? "chip selected" : "chip"}
                  onClick={() => {
                    setType(v);
                    setError("");
                  }}
                >
                  {tr(label)}
                </button>
              ))}
            </div>
            <label className="operation-select">
              {tr("m352")}
              <select
                aria-label={tr("m352")}
                value={type}
                onChange={(e) => {
                  setType(e.target.value);
                  setError("");
                }}
              >
                {operations
                  .filter(
                    ([v]) =>
                      data.profiles.length ||
                      !v.startsWith("credit_") ||
                      v === "credit_configure",
                  )
                  .map(([v, t]) => (
                    <option key={v} value={v}>
                      {t}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
      {type === "credit_allocate" ? (
        <PurchaseRepaymentForm
          intent={intent}
          data={data}
          onDone={onDone}
          onClose={onClose}
          onBusyChange={setCreditBusy}
        />
      ) : data.credit_workflow_version === 11 &&
        [
          "credit_purchase",
          "credit_installment",
          "credit_correct",
          "credit_reschedule",
          "credit_cancel",
          "credit_repay",
          "credit_refund",
          "credit_stop",
          "credit_details",
          "credit_statement",
        ].includes(type) ? (
        <CreditWorkflowForm
          key={type}
          intent={intent}
          type={type}
          data={data}
          template={template === "installment"}
          accounts={accounts}
          onBusyChange={setCreditBusy}
          onDone={onDone}
          onClose={onClose}
        />
      ) : type === "account" || type === "transaction" ? (
        <TransactionForm
          accounts={accounts.filter(
            (a) => a.kind === "cash" || a.kind === "bank",
          )}
          opening={type === "account"}
          cashOnly
          onCancel={onClose}
          onDone={async () => {
            await onDone();
            onClose();
          }}
        />
      ) : (
        <form
          key={type}
          onSubmit={submit}
          onChange={() => setRecurringPreview(null)}
        >
          <fieldset disabled={busy} className="smart-fields">
            {["obligation", "contribution", "optional"].includes(type) &&
              !intent.item && (
                <div
                  className="template-chips"
                  role="group"
                  aria-label={tr("qtTemplates")}
                >
                  {obligationTemplates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={template === t.id ? "chip selected" : "chip"}
                      aria-pressed={template === t.id}
                      onClick={(e) =>
                        applyTemplate(t.id, e.currentTarget.form!)
                      }
                    >
                      <Icon name={templateIcon(t.id)} size={16} />
                      {t[getLanguage()]}
                    </button>
                  ))}
                </div>
              )}
            {["obligation", "contribution", "optional"].includes(type) && (
              <Disclosure label={tr("obligationTemplates")}>
                {["obligation", "contribution", "optional"].includes(type) && (
                  <section className="template-panel">
                    <label>
                      {tr("obligationTemplates")}
                      <select
                        aria-label={tr("obligationTemplates")}
                        value={template}
                        onChange={(e) =>
                          applyTemplate(e.target.value, e.currentTarget.form!)
                        }
                      >
                        <option value="">{tr("templateChoose")}</option>
                        {obligationTemplates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t[getLanguage()]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="small muted">{tr("templateHelp")}</p>
                    <p className="small muted">{tr("templateCardHelp")}</p>
                  </section>
                )}
              </Disclosure>
            )}
            {duplicateSignature && (
              <div className="notice" role="status">
                <p>{tr("duplicateWarning")}</p>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={duplicateApproved}
                    onChange={(e) => setDuplicateApproved(e.target.checked)}
                  />
                  {tr("duplicateConfirm")}
                </label>
              </div>
            )}
            {["pay", "payment_edit", "legacy_settle"].includes(type) && (
              <CalendarField
                label={tr("paymentDate")}
                name="date"
                defaultValue={intent.payment?.payment_date ?? cairoDate()}
                max={cairoDate()}
                required
              />
            )}
            {type === "contribution" && <p>{tr("m353")}</p>}
            {item?.cancelled && <p className="notice">{tr("m354")}</p>}
            {(isRule ||
              isWish ||
              [
                "credit_purchase",
                "credit_installment",
                "credit_advance",
                "credit_opening",
                "credit_correct",
                "legacy_contract_edit",
              ].includes(type)) && (
              <label>
                {tr(
                  isWish
                    ? "purchaseName"
                    : kind === "obligation"
                      ? "itemName"
                      : "descriptionName",
                )}
                <input
                  name="title"
                  required
                  maxLength={120}
                  defaultValue={
                    contract?.title ??
                    evt?.title ??
                    item?.title ??
                    wish?.title ??
                    (type === "salary" ? tr("m355") : "")
                  }
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </label>
            )}
            {type === "salary" &&
              data.items.some((i) => i.kind === "income") && (
                <label>
                  {tr("m356")}
                  <select
                    aria-label={tr("m356")}
                    name="existing_income"
                    value={existingIncome}
                    onChange={(e) => {
                      setExistingIncome(e.target.value);
                      const selected = data.items.find(
                        (i) => i.series_id === e.target.value,
                      );
                      const form = e.currentTarget.form;
                      if (selected && form) {
                        (
                          form.elements.namedItem("amount") as HTMLInputElement
                        ).value = toInput(selected.amount_minor);
                        (
                          form.elements.namedItem("title") as HTMLInputElement
                        ).value = selected.title;
                      }
                    }}
                  >
                    <option value="">{tr("m357")}</option>
                    {data.items
                      .filter((i) => i.kind === "income")
                      .map((i) => (
                        <option value={i.series_id} key={i.series_id}>
                          {i.title} · {M(i.amount_minor)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            {type === "salary" &&
              data.items.some((i) => i.kind === "income") &&
              !existingIncome && (
                <label className="check-label">
                  <input type="checkbox" required />
                  {tr("m358")}
                </label>
              )}

            {type === "item_edit" && (
              <>
                {isRecurringEdit ? (
                  <fieldset className="recurring-scope-options">
                    <legend>{tr("rsScope")}</legend>
                    {(
                      [
                        ["month", "rsMonth"],
                        ["forward", "rsForward"],
                        ["series", "rsSeries"],
                      ] as const
                    ).map(([value, label]) => (
                      <label className="recurring-scope-option" key={value}>
                        <input
                          type="radio"
                          name="scope"
                          value={value}
                          defaultChecked={value === "forward"}
                        />
                        <span>{tr(label)}</span>
                      </label>
                    ))}
                  </fieldset>
                ) : (
                  <label>
                    {tr("m359")}
                    <select
                      aria-label={tr("m359")}
                      name="scope"
                      defaultValue="month"
                    >
                      <option value="month">{tr("rsMonth")}</option>
                      <option value="forward">{tr("rsForward")}</option>
                    </select>
                  </label>
                )}
                {isRecurringEdit && (
                  <>
                    {data.recurring_edit_version !== 13 && (
                      <p className="notice">{tr("rsMigration")}</p>
                    )}
                    <Disclosure label={tr("uxOptions")}>
                      <label>
                        {tr("rsOverridePolicy")}
                        <select
                          name="override_policy"
                          defaultValue="replace_changed"
                        >
                          <option value="replace_changed">
                            {tr("rsReplace")}
                          </option>
                          <option value="keep">{tr("rsKeep")}</option>
                        </select>
                      </label>
                      <label>
                        {tr("rsCategory")}
                        <select
                          name="category"
                          defaultValue={item?.category ?? ""}
                        >
                          <option value="">{tr("rsNoCategory")}</option>
                          {item?.category &&
                            !(item.category in iconCategories) && (
                              <option value={item.category}>
                                {item.category}
                              </option>
                            )}
                          {Object.entries(iconCategories).map(([id, label]) => (
                            <option key={id} value={id}>
                              {label[getLanguage()]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </Disclosure>
                  </>
                )}
              </>
            )}
            {isPay && (
              <div className="form-context">
                <strong>
                  <Icon name="budget" /> {item!.title}
                </strong>
                <p>
                  {tr("m134")} {M(item!.amount_minor)} {tr("m362")}{" "}
                  {M(item!.remaining_minor)}
                </p>
                <p>
                  {incomePay
                    ? tr("m363")
                    : methodName(item!.method, item!.payment_channel)}
                </p>
              </div>
            )}
            {evt && (
              <div className="form-context">
                <strong>{evt.title}</strong>
                <p>
                  {M(evt.amount_minor)} · {formatDate(evt.event_date)}
                </p>
              </div>
            )}
            {isPay &&
              item?.method !== "cash" &&
              data.unlinked_credit_events?.some(
                (e) => e.card_id === item?.card_id,
              ) && (
                <label>
                  {tr("m364")}
                  <select
                    aria-label={tr("m364")}
                    value={existingEvent}
                    onChange={(e) => {
                      setExistingEvent(e.target.value);
                      const linked = data.unlinked_credit_events!.find(
                        (x) => x.id === e.target.value,
                      );
                      const input = e.target.form?.elements.namedItem(
                        "amount",
                      ) as HTMLInputElement | null;
                      if (input)
                        input.value = linked
                          ? toInput(linked.amount_minor)
                          : toInput(item!.remaining_minor);
                    }}
                  >
                    <option value="">{tr("m365")}</option>
                    {data
                      .unlinked_credit_events!.filter(
                        (e) => e.card_id === item?.card_id,
                      )
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.title} · {M(e.amount_minor)} ·{" "}
                          {formatDate(e.event_date)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            {showAmount && (
              <label>
                {incomePay
                  ? tr("m366")
                  : type === "credit_correct"
                    ? tr("m367")
                    : tr("m052")}{" "}
                {tr("m368")}
                <input
                  name="amount"
                  inputMode="decimal"
                  dir="ltr"
                  defaultValue={
                    amountDefault === undefined ? "" : toInput(amountDefault)
                  }
                  readOnly={!!existingEvent}
                  required
                />
              </label>
            )}
            {type === "legacy_contract_edit" && (
              <>
                <label>
                  {tr("m369")}
                  <input
                    name="periods"
                    type="number"
                    min="1"
                    max="360"
                    defaultValue={contract?.periods}
                    required
                  />
                </label>
                <CalendarField
                  label={tr("m062")}
                  name="start_date"
                  defaultValue={contract?.start_date}
                  required
                />
                {contract?.kind === "association" && (
                  <label>
                    {tr("m370")}
                    <input
                      name="payout_period"
                      type="number"
                      min="1"
                      max="360"
                      defaultValue={contract.payout_period}
                      required
                    />
                  </label>
                )}
              </>
            )}
            {type === "journal_edit" && (
              <label>
                {tr("m371")}
                <input
                  name="description"
                  defaultValue={intent.transaction?.description}
                  maxLength={240}
                />
              </label>
            )}
            {type === "income" && (
              <label>
                {tr("m372")}
                <select aria-label={tr("m372")} name="income_type">
                  <option value="bonus">{tr("m373")}</option>
                  <option value="incentive">{tr("m374")}</option>
                  <option value="additional">{tr("m375")}</option>
                </select>
              </label>
            )}
            {isRule && (
              <CalendarField
                label={tr("dueDate")}
                name="due_date"
                key={existingIncome || item?.series_id || type}
                defaultValue={
                  item?.due_date ??
                  data.items.find((i) => i.series_id === existingIncome)
                    ?.due_date ??
                  monthlyDate(month, 1)
                }
                nominalDay={
                  item?.due_day ??
                  data.items.find((i) => i.series_id === existingIncome)
                    ?.due_day ??
                  1
                }
                required
              />
            )}
            {(isRule || isWish) && (
              <Disclosure label={tr("uxOptions")}>
                {(isRule || isWish) && (
                  <FinancialIconPicker
                    value={emoji}
                    onChange={(v) => {
                      setEmoji(v);
                      setRecurringPreview(null);
                    }}
                  />
                )}
                {isRule && (
                  <>
                    {!["salary", "contribution"].includes(type) && (
                      <label className="check-label">
                        <input
                          name="recurring"
                          type="checkbox"
                          defaultChecked={item?.recurring ?? false}
                        />
                        {tr("m379")}
                      </label>
                    )}
                    {kind === "obligation" && (
                      <label>
                        {tr("m380")}
                        <select
                          aria-label={tr("m380")}
                          name="essential"
                          defaultValue={
                            item?.essential === false ? "optional" : "essential"
                          }
                        >
                          <option value="essential">{tr("m198")}</option>
                          <option value="optional">{tr("m199")}</option>
                        </select>
                      </label>
                    )}
                  </>
                )}
              </Disclosure>
            )}
            {(isWish || (isRule && kind !== "income")) && (
              <label>
                {tr("m381")}
                <select
                  aria-label={tr("m381")}
                  value={method === "cash" ? channel : "visa"}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (["cash", "debit", "bank", "split"].includes(v)) {
                      setMethod("cash");
                      setChannel(v as typeof channel);
                    } else setMethod(v as typeof method);
                  }}
                >
                  <option value="cash">{tr("cash")}</option>
                  <option value="debit">{tr("debit")}</option>
                  {channel === "bank" && (
                    <option value="bank">
                      {tr("legacyChannel")}: {tr("bank")}
                    </option>
                  )}
                  {channel === "split" && (
                    <option value="split">
                      {tr("legacyChannel")}: {tr("split")}
                    </option>
                  )}
                  {data.profiles.length > 0 && (
                    <option value="visa">{tr("m383")}</option>
                  )}
                </select>
              </label>
            )}
            {(isWish || (isRule && kind !== "income")) && method !== "cash" && (
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={method === "credit"}
                  onChange={(e) =>
                    setMethod(e.target.checked ? "credit" : "visa")
                  }
                />
                {tr("m384")}
              </label>
            )}
            {((isRule && kind !== "income") || isWish) &&
              method === "cash" &&
              channel === "split" && (
                <label>
                  {tr("cashShare")}
                  <input
                    name="cash_share"
                    inputMode="decimal"
                    defaultValue={toInput(
                      item?.cash_share_minor ?? wish?.cash_share_minor ?? 0,
                    )}
                    required
                  />
                </label>
              )}
            {isPay && item?.method === "cash" && !incomePay && (
              <>
                <label>
                  {tr("m381")}
                  <select
                    aria-label={tr("m381")}
                    value={channel}
                    onChange={(e) =>
                      setChannel(e.target.value as typeof channel)
                    }
                  >
                    {(["cash", "debit"] as const).map((c) => (
                      <option key={c} value={c}>
                        {tr(c)}
                      </option>
                    ))}
                  </select>
                </label>
                {channel === "split" && (
                  <>
                    <label>
                      {tr("cashPart")}
                      <input name="cash_part" inputMode="decimal" required />
                    </label>
                    {selectCash(
                      tr("cashAccount"),
                      "cash_account",
                      cash.filter((a) => a.kind === "cash"),
                    )}
                    <label>
                      {tr("debitPart")}
                      <input name="debit_part" inputMode="decimal" required />
                    </label>
                    {selectCash(
                      tr("bankAccount"),
                      "bank_account",
                      cash.filter((a) => a.kind === "bank"),
                    )}
                  </>
                )}
              </>
            )}
            {type === "payment_edit" && intent.payment?.source !== "credit" && (
              <label>
                {tr("m381")}
                <select
                  aria-label={tr("m381")}
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as typeof channel)}
                >
                  {(["cash", "debit"] as const).map((c) => (
                    <option key={c} value={c}>
                      {tr(c)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {type === "legacy_settle" && (
              <label>
                {tr("m381")}
                <select
                  aria-label={tr("m381")}
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as typeof channel)}
                >
                  {(["cash", "debit"] as const).map((c) => (
                    <option key={c} value={c}>
                      {tr(c)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {type === "withdrawal" && (
              <>
                <p className="notice">{tr("withdrawalNote")}</p>
                {selectCash(
                  tr("bankAccount"),
                  "source_id",
                  cash.filter((a) => a.kind === "bank"),
                )}
                {selectCash(
                  tr("cashAccount"),
                  "destination_id",
                  cash.filter((a) => a.kind === "cash"),
                )}
              </>
            )}
            {(((isRule || isWish) && method !== "cash" && kind !== "income") ||
              (isCredit &&
                ![
                  "credit_configure",
                  "credit_cancel",
                  "credit_correct",
                  "credit_refund",
                ].includes(type))) &&
              selectCard}
            {((method === "credit" && (isRule || isWish)) ||
              [
                "credit_installment",
                "credit_opening",
                "credit_correct",
              ].includes(type)) && (
              <label>
                {tr("m385")}
                <input
                  name="periods"
                  type="number"
                  min="1"
                  max="120"
                  defaultValue={
                    evt?.periods ?? wish?.periods ?? item?.periods ?? 6
                  }
                  required
                />
              </label>
            )}
            {type === "credit_opening" &&
              !!data.existing_installments?.length && (
                <label>
                  {tr("m386")}
                  <select
                    aria-label={tr("m386")}
                    name="legacy_obligation_id"
                    value={legacyId}
                    onChange={(e) => {
                      setLegacyId(e.target.value);
                      const linked = data.existing_installments!.find(
                        (x) => x.id === e.target.value,
                      );
                      const input = e.target.form?.elements.namedItem(
                        "amount",
                      ) as HTMLInputElement | null;
                      if (linked && input)
                        input.value = toInput(linked.outstanding_minor);
                    }}
                  >
                    <option value="">{tr("m387")}</option>
                    {data.existing_installments!.map((o) => (
                      <option value={o.id} key={o.id}>
                        {o.title} · {M(o.outstanding_minor)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            {[
              "credit_purchase",
              "credit_installment",
              "credit_advance",
            ].includes(type) && (
              <CalendarField
                label={tr("m388")}
                name="date"
                defaultValue={cairoDate()}
                max={cairoDate()}
                required
              />
            )}
            {([
              "credit_purchase",
              "credit_installment",
              "credit_advance",
              "credit_opening",
              "credit_correct",
            ].includes(type) ||
              (isPay && item?.method !== "cash" && !existingEvent)) && (
              <CalendarField
                label={tr("m389")}
                name="first_due"
                required={type === "credit_opening" && !legacyId}
                defaultValue={undefined}
              />
            )}
            {(type === "credit_advance" ||
              type === "journal_edit" ||
              (data.planner_version !== 12 &&
                (["payment_edit", "legacy_settle", "credit_repay"].includes(
                  type,
                ) ||
                  (isPay && item?.method === "cash")))) &&
              selectCash(tr("m335"), "account_id")}
            {data.planner_version !== 12 &&
              ["pay", "payment_edit", "legacy_settle"].includes(type) && (
                <p className="notice">{tr("plannerUpgrade")}</p>
              )}
            {type === "journal_edit" &&
              intent.transaction?.kind === "transfer" &&
              selectCash(tr("m391"), "destination_id")}
            {type === "credit_advance" && (
              <>
                <p className="muted small">{tr("m392")}</p>
                <label>
                  {tr("m393")}
                  <input
                    name="fee"
                    inputMode="decimal"
                    defaultValue={evt ? toInput(evt.fee_minor) : undefined}
                  />
                </label>
                <label>
                  {tr("m394")}
                  <input
                    name="interest"
                    inputMode="decimal"
                    defaultValue={evt ? "0.00" : undefined}
                  />
                </label>
              </>
            )}
            {type === "credit_repay" && (
              <label className="check-label">
                <input name="allow_credit" type="checkbox" />
                {tr("m395")}
              </label>
            )}
            {type === "credit_configure" && (
              <>
                <label>
                  {tr("m396")}
                  <input
                    name="name"
                    required
                    maxLength={80}
                    defaultValue={
                      profile?.name ??
                      accounts.find((a) => a.id === intent.accountId)?.name ??
                      ""
                    }
                  />
                </label>
                <label>
                  {tr("m397")}
                  <input
                    name="bank"
                    maxLength={100}
                    defaultValue={profile?.bank}
                  />
                </label>
                <label>
                  {tr("m398")}
                  <input
                    name="limit"
                    inputMode="decimal"
                    required
                    defaultValue={profile ? toInput(profile.limit_minor) : ""}
                  />
                </label>
                {!profile ? (
                  <>
                    <label>
                      {tr("m399")}
                      <input name="available" inputMode="decimal" required />
                    </label>
                    <CalendarField
                      label={tr("m400")}
                      name="opening_due"
                      defaultValue={month + "-01"}
                      required
                    />
                    <p className="muted small">{tr("m401")}</p>
                  </>
                ) : (
                  <p>
                    {tr("m402")} {M(profile.available_minor)}
                    {tr("m403")}
                  </p>
                )}
                <div className="form-grid">
                  <CalendarField
                    label={tr("closingDate")}
                    name="statement_date"
                    defaultValue={monthlyDate(
                      month,
                      profile?.statement_day ?? 20,
                    )}
                    nominalDay={profile?.statement_day ?? 20}
                    required
                  />
                  <CalendarField
                    label={tr("ccPaymentDue")}
                    name="payment_due_date"
                    defaultValue={monthlyDate(
                      new Date(
                        Date.UTC(
                          Number(month.slice(0, 4)),
                          Number(month.slice(5, 7)) -
                            1 +
                            (profile?.due_offset ?? 1),
                          1,
                        ),
                      )
                        .toISOString()
                        .slice(0, 7),
                      profile?.due_day ?? 10,
                    )}
                    nominalDay={profile?.due_day ?? 10}
                    required
                  />
                </div>
                <details>
                  <summary>{tr("m410")}</summary>
                  <label>
                    {tr("m411")}
                    <input
                      name="advance_fee"
                      inputMode="decimal"
                      defaultValue={toInput(profile?.advance_fee_minor)}
                    />
                  </label>
                  <label>
                    {tr("m412")}
                    <input
                      name="advance_percent"
                      inputMode="decimal"
                      defaultValue={toInput(profile?.advance_fee_bps)}
                    />
                  </label>
                  <label>
                    {tr("m413")}
                    <input
                      name="advance_interest"
                      inputMode="decimal"
                      defaultValue={toInput(profile?.advance_interest_minor)}
                    />
                  </label>
                </details>
              </>
            )}
            {type === "credit_correct" && (
              <label>
                {tr("m414")}
                <input
                  name="from_month"
                  type="month"
                  defaultValue={month}
                  required
                />
              </label>
            )}
            {type === "credit_correct" && (
              <p className="muted small">
                {tr("m415")} {month}
                {tr("m416")}
              </p>
            )}
            {type === "credit_cancel" && (
              <label className="check-label">
                <input type="checkbox" required />
                {tr("m417")}
              </label>
            )}
            {type === "credit_allocate" ? (
              <PurchaseRepaymentForm
                intent={intent}
                data={data}
                onDone={onDone}
                onClose={onClose}
                onBusyChange={setCreditBusy}
              />
            ) : (
              data.credit_workflow_version === 11 &&
              type === "credit_advance" && (
                <label>
                  {tr("ccCategory")}
                  <input
                    name="category"
                    defaultValue={evt?.category ?? ""}
                    maxLength={80}
                  />
                </label>
              )
            )}
            <Disclosure
              label={tr("notesOptional")}
              open={!!notesContext.get(noteTarget)}
            >
              <NotesField
                key={noteTarget?.entity + ":" + noteTarget?.id}
                target={noteTarget}
              />
            </Disclosure>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            {recurringPreview && (
              <>
                <RecurringImpact preview={recurringPreview} />
                <button type="button" onClick={() => setRecurringPreview(null)}>
                  {tr("rsRefreshPreview")}
                </button>
              </>
            )}
            {(command.error || legacy.error || recurring.error) && (
              <p role="alert" className="error">
                {command.error || legacy.error || recurring.error}
              </p>
            )}
            <button
              className="primary"
              disabled={
                busy ||
                !navigator.onLine ||
                (isRecurringEdit &&
                  (data.recurring_edit_version !== 13 ||
                    (!!recurringPreview &&
                      (!recurringPreview.eligible ||
                        recurringPreview.changed_fields.length === 0))))
              }
            >
              {busy
                ? isRecurringEdit && !recurring.busy
                  ? tr("rsLoadingPreview")
                  : tr("m418")
                : isRecurringEdit
                  ? tr(recurringPreview ? "rsConfirm" : "rsPreviewButton")
                  : type === "credit_cancel"
                    ? tr("m419")
                    : isPay
                      ? tr("m420")
                      : tr("m421")}
            </button>
          </fieldset>
        </form>
      )}
    </dialog>
  );
}
