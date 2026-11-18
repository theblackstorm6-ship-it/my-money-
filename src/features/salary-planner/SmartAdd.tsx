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
const operations = [
  ["salary", "💰 راتب أساسي متكرر"],
  ["income", "✨ مكافأة / حافز / دخل إضافي"],
  ["obligation", "📌 التزام أساسي"],
  ["contribution", "🤝 مساهمة دورية — التزام عادي"],
  ["optional", "🛍️ شراء اختياري مخطط"],
  ["credit_purchase", "💳 شراء عادي بالبطاقة"],
  ["credit_installment", "🧾 شراء بالتقسيط"],
  ["credit_advance", "🏧 سحب نقدي"],
  ["credit_repay", "↗ سداد بطاقة"],
  ["credit_opening", "📅 قسط / دين بطاقة قائم"],
  ["credit_configure", "▰ إضافة بطاقة"],
  ["wish_create", "♡ إضافة إلى الرغبات"],
  ["account", "🏦 حساب نقدي أو بنكي"],
];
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
        (intent.type === "contribution" ? "🤝" : "📌"),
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
    dialog.current?.showModal();
    return () => dialog.current?.close();
  }, []);
  const command = useCommand("salary_command", async () => {
      await onDone();
      onClose();
    }),
    legacy = useCommand("obligation_command", async () => {
      await onDone();
      onClose();
    });
  const busy = command.busy || legacy.busy;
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
  const isPay = type === "pay",
    incomePay = isPay && item?.kind === "income";
  const isCredit = type.startsWith("credit_");
  const showAmount =
    type !== "credit_cancel" &&
    type !== "credit_configure" &&
    type !== "account";
  const amountDefault =
    type === "item_edit" && item?.cancelled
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
    label = "الحساب النقدي / البنكي",
    name = "account_id",
  ) => (
    <label>
      {label}
      <select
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
        {cash.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
  const selectCard = (
    <label>
      البطاقة
      <select
        name="card_id"
        value={cardId}
        onChange={(e) => setCardId(e.target.value)}
        required
      >
        <option value="" disabled>
          اختر بطاقة مضبوطة
        </option>
        {data.profiles.map((p) => (
          <option key={p.card_id} value={p.card_id}>
            {p.name} · متاح {M(p.available_minor)}
          </option>
        ))}
      </select>
    </label>
  );
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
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
        !window.confirm(
          "تأكيد التصحيح أو الإلغاء؟ يُحفظ القيد السابق ويُعكس بأمان قبل تسجيل التصحيح.",
        )
      )
        return;
      const form: Record<string, unknown> = Object.fromEntries(f.entries());
      delete form.amount;
      form.month = String(f.get("month") || month) + "-01";
      if (showAmount)
        form.amount_minor = parseMoney(String(f.get("amount") ?? "0"));
      let action = type;
      if (type === "journal_edit") form.id = intent.transaction!.id;
      if (type === "legacy_contract_edit") form.id = contract!.id;
      if (type === "payment_edit") {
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
        form.due_day = Number(f.get("due_day") || 1);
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
        form.date = cairoDate();
        if (existingEvent) form.existing_event_id = existingEvent;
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
        form.statement_day = Number(f.get("statement_day"));
        form.due_day = Number(f.get("due_day"));
        form.due_offset = Number(f.get("due_offset"));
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
        await legacy.run("settle", {
          schedule_id: intent.schedule!.id,
          account_id: f.get("account_id"),
          amount_minor: form.amount_minor,
        });
        return;
      }
      if (
        evt &&
        (["credit_repay", "credit_advance"].includes(type) ||
          (type === "credit_refund" && evt.kind === "refund"))
      )
        action = "credit_event_replace";
      await command.run(action, form);
    } catch (e) {
      setError(e instanceof Error ? e.message : "تحقق من البيانات.");
    }
  }
  const heading =
    type === "journal_edit"
      ? "تصحيح قيد نقدي مستقل"
      : type === "legacy_contract_edit"
        ? "تصحيح عقد / قسط قائم"
        : type === "payment_edit"
          ? "تعديل مبلغ التأكيد"
          : type === "pay"
            ? incomePay
              ? "تأكيد استلام الدخل"
              : "تسجيل دفعة"
            : type === "item_edit"
              ? "تعديل الالتزام"
              : type === "credit_refund"
                ? "استرداد شراء"
                : type === "credit_correct"
                  ? "تصحيح القيمة والأقساط المستقبلية"
                  : type === "credit_cancel"
                    ? "إلغاء إدخال خاطئ"
                    : type === "buffer"
                      ? "هامش الأمان"
                      : type === "legacy_settle"
                        ? "سداد التزام قائم"
                        : "إضافة ذكية";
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
          <span className="eyebrow">MY MONEY</span>
          <h2 id="smart-heading">{heading}</h2>
        </div>
        <button
          className="quiet"
          aria-label="إغلاق الإضافة"
          disabled={busy}
          onClick={onClose}
        >
          ✕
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
          "wish_edit",
          "transaction",
          "payment_edit",
          "journal_edit",
          "legacy_contract_edit",
        ].includes(type) && (
          <label className="operation-select">
            ماذا تريد أن تضيف؟
            <select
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
        )}
      {type === "account" || type === "transaction" ? (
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
        <form key={type} onSubmit={submit}>
          <fieldset disabled={busy} className="smart-fields">
            {type === "contribution" && (
              <p>
                المساهمة التزام متكرر عادي. أضف أي قبض متوقع كبند دخل مستقل؛
                الإيقاف لا يحذف قبضاً أو دفعة مؤكدة.
              </p>
            )}
            {item?.cancelled && (
              <p className="notice">
                هذا البند متوقف. التعديل لا يعيد تفعيله؛ استخدم «إعادة هذا الشهر
                فقط» أو التراجع عن الإيقاف.
              </p>
            )}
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
                العنوان
                <input
                  name="title"
                  required
                  maxLength={120}
                  defaultValue={
                    contract?.title ??
                    evt?.title ??
                    item?.title ??
                    wish?.title ??
                    (type === "salary" ? "الراتب الأساسي" : "")
                  }
                  autoComplete="off"
                />
              </label>
            )}
            {type === "salary" &&
              data.items.some((i) => i.kind === "income") && (
                <label>
                  الربط بدخل مخطط قائم لمنع التكرار
                  <select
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
                    <option value="">راتب جديد مستقل عن الدخول الحالية</option>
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
                  أؤكد أن هذا راتب جديد مستقل عن الدخول المخططة الحالية، ولن
                  أضيف الراتب نفسه مرتين.
                </label>
              )}
            {isRule && (
              <label>
                الشهر
                <input
                  name="month"
                  type="month"
                  defaultValue={month}
                  required
                />
              </label>
            )}
            {type === "item_edit" && (
              <label>
                تطبيق التعديل
                <select name="scope" defaultValue="month">
                  <option value="month">هذا الشهر فقط</option>
                  <option value="forward">من هذا الشهر فصاعداً</option>
                </select>
              </label>
            )}
            {isPay && (
              <div className="form-context">
                <strong>
                  {item!.emoji} {item!.title}
                </strong>
                <p>
                  التقدير الأصلي {M(item!.amount_minor)} · المتبقي{" "}
                  {M(item!.remaining_minor)}
                </p>
                <p>
                  {incomePay
                    ? "أدخل المستلم فعلياً. يُحفظ التقدير الأصلي للمقارنة."
                    : methodName(item!.method)}
                </p>
              </div>
            )}
            {evt && (
              <div className="form-context">
                <strong>{evt.title}</strong>
                <p>
                  {M(evt.amount_minor)} · {evt.event_date}
                </p>
              </div>
            )}
            {isPay &&
              item?.method !== "cash" &&
              data.unlinked_credit_events?.some(
                (e) => e.card_id === item?.card_id,
              ) && (
                <label>
                  شراء جديد أم عملية مسجلة؟
                  <select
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
                    <option value="">إنشاء شراء جديد عند التأكيد</option>
                    {data
                      .unlinked_credit_events!.filter(
                        (e) => e.card_id === item?.card_id,
                      )
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.title} · {M(e.amount_minor)} · {e.event_date}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            {showAmount && (
              <label>
                {incomePay
                  ? "المبلغ المستلم فعلياً"
                  : type === "credit_correct"
                    ? "القيمة الإجمالية المصححة، شاملة المدفوع"
                    : "المبلغ"}{" "}
                · ج.م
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
                  عدد الدفعات
                  <input
                    name="periods"
                    type="number"
                    min="1"
                    max="360"
                    defaultValue={contract?.periods}
                    required
                  />
                </label>
                <label>
                  تاريخ أول دفعة
                  <input
                    name="start_date"
                    type="date"
                    defaultValue={contract?.start_date}
                    required
                  />
                </label>
                {contract?.kind === "association" && (
                  <label>
                    دور القبض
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
                وصف القيد
                <input
                  name="description"
                  defaultValue={intent.transaction?.description}
                  maxLength={240}
                />
              </label>
            )}
            {type === "income" && (
              <label>
                نوع الدخل
                <select name="income_type">
                  <option value="bonus">مكافأة</option>
                  <option value="incentive">حافز</option>
                  <option value="additional">دخل إضافي</option>
                </select>
              </label>
            )}
            {(isRule || isWish) && (
              <>
                <label>
                  رمز البند
                  <input
                    value={emoji}
                    onChange={(e) => setEmoji(e.target.value)}
                    maxLength={16}
                  />
                </label>
                <div className="emoji-picker">
                  {["💰", "🏠", "📌", "🚗", "🛒", "💊", "📱", "🎓", "✨"].map(
                    (v) => (
                      <button
                        type="button"
                        key={v}
                        aria-label={"اختيار " + v}
                        onClick={() => setEmoji(v)}
                      >
                        {v}
                      </button>
                    ),
                  )}
                </div>
              </>
            )}
            {isRule && (
              <>
                <label>
                  يوم الاستحقاق / الاستلام
                  <input
                    name="due_day"
                    type="number"
                    min="1"
                    max="31"
                    defaultValue={item?.due_day ?? 1}
                    required
                  />
                </label>
                {!["salary", "contribution"].includes(type) && (
                  <label className="check-label">
                    <input
                      name="recurring"
                      type="checkbox"
                      defaultChecked={item?.recurring ?? false}
                    />
                    يتكرر كل شهر
                  </label>
                )}
                {kind === "obligation" && (
                  <label>
                    التصنيف
                    <select
                      name="essential"
                      defaultValue={
                        item?.essential === false ? "optional" : "essential"
                      }
                    >
                      <option value="essential">أساسي</option>
                      <option value="optional">اختياري</option>
                    </select>
                  </label>
                )}
              </>
            )}
            {(isWish || (isRule && kind !== "income")) && (
              <label>
                طريقة الدفع
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as typeof method)}
                >
                  <option value="cash">نقدي / حساب بنكي</option>
                  {data.profiles.length > 0 && (
                    <option value="visa">Visa · بطاقة بدفعة واحدة</option>
                  )}
                  {data.profiles.length > 0 && (
                    <option value="credit">Credit · تقسيط على البطاقة</option>
                  )}
                </select>
              </label>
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
                عدد الأقساط المستقبلية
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
                  ربط قسط قائم لمنع احتسابه مرتين
                  <select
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
                    <option value="">دين يدوي غير مسجل كقسط سابق</option>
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
              <label>
                تاريخ العملية
                <input
                  name="date"
                  type="date"
                  defaultValue={cairoDate()}
                  max={cairoDate()}
                  required
                />
              </label>
            )}
            {([
              "credit_purchase",
              "credit_installment",
              "credit_advance",
              "credit_opening",
              "credit_correct",
            ].includes(type) ||
              (isPay && item?.method !== "cash" && !existingEvent)) && (
              <label>
                تاريخ الاستحقاق / أول قسط (تجاوز يدوي اختياري)
                <input
                  name="first_due"
                  type="date"
                  required={type === "credit_opening" && !legacyId}
                  defaultValue={undefined}
                />
              </label>
            )}
            {(type === "credit_repay" ||
              type === "credit_advance" ||
              (isPay && (incomePay || item?.method === "cash")) ||
              type === "legacy_settle" ||
              type === "payment_edit" ||
              type === "journal_edit") &&
              selectCash(
                type === "credit_advance"
                  ? "الحساب المستلم للسحب"
                  : "الحساب النقدي / البنكي",
              )}
            {type === "journal_edit" &&
              intent.transaction?.kind === "transfer" &&
              selectCash("إلى حساب", "destination_id")}
            {type === "credit_advance" && (
              <>
                <p className="muted small">
                  السحب ليس دخلاً. الرسوم والفائدة مصروف منفصل. اترك الحقول فارغة
                  لاستخدام إعدادات البطاقة؛ لا نفترض فترة سماح 55 يوماً.
                </p>
                <label>
                  رسوم السحب الفعلية (اختياري)
                  <input
                    name="fee"
                    inputMode="decimal"
                    defaultValue={evt ? toInput(evt.fee_minor) : undefined}
                  />
                </label>
                <label>
                  الفائدة المعروفة لهذه العملية (اختياري)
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
                السماح بمبلغ يزيد عن الدين ويُنشئ رصيداً دائناً
              </label>
            )}
            {type === "credit_configure" && (
              <>
                <label>
                  اسم البطاقة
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
                  البنك
                  <input
                    name="bank"
                    maxLength={100}
                    defaultValue={profile?.bank}
                  />
                </label>
                <label>
                  الحد الائتماني · ج.م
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
                      المتاح حالياً وفق البنك · ج.م
                      <input name="available" inputMode="decimal" required />
                    </label>
                    <label>
                      استحقاق الدين الافتتاحي غير الموزع
                      <input
                        name="opening_due"
                        type="date"
                        defaultValue={month + "-01"}
                        required
                      />
                    </label>
                    <p className="muted small">
                      الدين الافتتاحي = الحد − المتاح. مطابقة بطاقة قائمة تُسجّل
                      فرقاً افتتاحياً فقط، ولا تعيد كتابة العمليات السابقة.
                    </p>
                  </>
                ) : (
                  <p>
                    المتاح الفعلي: {M(profile.available_minor)}. تغيير الحد أو
                    قواعد البنك لا يعيد كتابة المديونية أو الأقساط السابقة.
                  </p>
                )}
                <div className="form-grid">
                  <label>
                    يوم قفل الكشف
                    <input
                      name="statement_day"
                      type="number"
                      min="1"
                      max="31"
                      defaultValue={profile?.statement_day ?? 20}
                      required
                    />
                  </label>
                  <label>
                    يوم السداد
                    <input
                      name="due_day"
                      type="number"
                      min="1"
                      max="31"
                      defaultValue={profile?.due_day ?? 10}
                      required
                    />
                  </label>
                </div>
                <label>
                  موعد السداد بعد شهر القفل
                  <select
                    name="due_offset"
                    defaultValue={profile?.due_offset ?? 1}
                  >
                    <option value="0">نفس الشهر</option>
                    <option value="1">الشهر التالي</option>
                    <option value="2">بعد شهرين</option>
                    <option value="3">بعد ثلاثة أشهر</option>
                  </select>
                </label>
                <details>
                  <summary>رسوم وفائدة السحب النقدي الافتراضية</summary>
                  <label>
                    رسوم ثابتة
                    <input
                      name="advance_fee"
                      inputMode="decimal"
                      defaultValue={toInput(profile?.advance_fee_minor)}
                    />
                  </label>
                  <label>
                    نسبة الرسوم %
                    <input
                      name="advance_percent"
                      inputMode="decimal"
                      defaultValue={toInput(profile?.advance_fee_bps)}
                    />
                  </label>
                  <label>
                    فائدة ثابتة معروفة لكل سحب (قابلة للتجاوز)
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
                التعديل من شهر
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
                يطبق تعديل الجدول من {month}. المدفوع والأقساط الأقدم يظلان كما
                هما؛ فرق القيمة يُسجل بقيد تصحيح.
              </p>
            )}
            {type === "credit_cancel" && (
              <label className="check-label">
                <input type="checkbox" required />
                أؤكد أن الإدخال خاطئ. يُحفظ السجل ويُنشأ قيد عكسي؛ لا تُحذف
                العمليات.
              </label>
            )}
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            {(command.error || legacy.error) && (
              <p role="alert" className="error">
                {command.error || legacy.error}
              </p>
            )}
            <button className="primary" disabled={busy || !navigator.onLine}>
              {busy
                ? "جارٍ الحفظ…"
                : type === "credit_cancel"
                  ? "تأكيد الإلغاء بقيد عكسي"
                  : isPay
                    ? "تأكيد الدفع / الاستلام"
                    : "حفظ ومزامنة"}
            </button>
            <p className="footnote">
              يحفظ بأمان في حسابك. كل المبالغ بالجنيه المصري.
            </p>
          </fieldset>
        </form>
      )}
    </dialog>
  );
}
