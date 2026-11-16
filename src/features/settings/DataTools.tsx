import { useState } from "react";
import { supabase } from "../../lib/supabase/client";
import { useRows, useCommand } from "../../hooks/useRows";
import { parseMoney } from "../../lib/financial/money";
import { cairoDate } from "../../lib/financial/dates";
import {
  makeBackup,
  verifyBackup,
  transactionCsv,
  download,
  type BackupEnvelope,
} from "../../lib/financial/backup";
import { ErrorMessage } from "../../components/ui/State";
type ImportRow = {
  source_id: string;
  title: string;
  amount: string;
  month: string;
  due_date: string;
  kind: string;
  mode: string;
  priority: number;
  recurring: boolean;
  selected: boolean;
  source_status?: string;
  warning?: string;
};
type Batch = {
  id: string;
  source_url: string;
  rows: unknown[];
  state: string;
  created_at: string;
};
export function DataTools({ onRefresh }: { onRefresh: () => Promise<void> }) {
  const batches = useRows<Batch>("import_batches");
  const command = useCommand("data_command", async () => {
    await Promise.all([batches.reload(), onRefresh()]);
  });
  const [rows, setRows] = useState<ImportRow[]>([]),
    [source, setSource] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [exporting, setExporting] = useState(false),
    [backup, setBackup] = useState<BackupEnvelope | null>(null),
    [backupSummary, setBackupSummary] = useState(""),
    [restoreConsent, setRestoreConsent] = useState(false);
  const patch = (i: number, data: Partial<ImportRow>) => {
    setRows((all) => all.map((r, n) => (i === n ? { ...r, ...data } : r)));
    setReviewed(false);
  };
  async function exportData(csv = false) {
    setExporting(true);
    setError("");
    try {
      const { data, error } = await supabase!.rpc("export_finance");
      if (error) throw Error();
      if (csv)
        download(
          `my-money-transactions-${cairoDate()}.csv`,
          transactionCsv(data.tables.transactions),
          "text/csv;charset=utf-8",
        );
      else
        download(
          `my-money-backup-${cairoDate()}.json`,
          JSON.stringify(await makeBackup(data), null, 2),
        );
      setNotice(
        "تم تجهيز التنزيل. النسخة تحتوي بيانات مالية خاصة؛ احفظها في مكان آمن خارج GitHub.",
      );
    } catch {
      setError("تعذر التصدير؛ تحقق من الاتصال والصلاحيات.");
    } finally {
      setExporting(false);
    }
  }
  return (
    <section className="panel">
      <h2>البيانات والاستيراد والنسخ الاحتياطي</h2>
      {[error, command.error, batches.error].filter(Boolean).map((s, i) => (
        <ErrorMessage key={i}>{s}</ErrorMessage>
      ))}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      <div className="actions">
        <button
          disabled={exporting || !navigator.onLine}
          onClick={() => void exportData()}
        >
          تنزيل نسخة JSON كاملة
        </button>
        <button
          disabled={exporting || !navigator.onLine}
          onClick={() => void exportData(true)}
        >
          تصدير المعاملات CSV
        </button>
      </div>
      <p className="small muted">
        النسخة لا تشمل كلمة المرور أو جلسة الدخول، لكنها تحتوي بيانات مالية
        حساسة. CSV للعرض وليس للاستعادة.
      </p>
      <details>
        <summary>استعادة نسخة مع مراجعة</summary>
        <label>
          ملف النسخة
          <input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              setError("");
              setBackup(null);
              setRestoreConsent(false);
              try {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 21000000) throw Error();
                const value = JSON.parse(await file.text());
                const p = await verifyBackup(value);
                const user = (await supabase!.auth.getSession()).data.session
                  ?.user.id;
                if (p.user_id !== user) throw Error("النسخة تخص مستخدماً آخر");
                setBackup(value);
                setBackupSummary(
                  `${p.tables.accounts.length} حساب · ${p.tables.transactions.length} معاملة · إصدار ${p.schema_version}.`,
                );
              } catch {
                setError("تعذر التحقق من النسخة أو ملكيتها.");
              }
            }}
          />
        </label>
        {backup && (
          <>
            <p>{backupSummary}</p>
            <p>
              الاستعادة تضيف السجلات المفقودة فقط؛ لا تحذف أو تستبدل البيانات.
              أي تعارض يلغي العملية كلها.
            </p>
            <label>
              راجعت النسخة وأوافق على إضافتها
              <input
                type="checkbox"
                checked={restoreConsent}
                onChange={(e) => setRestoreConsent(e.target.checked)}
              />
            </label>
            <button
              disabled={!restoreConsent || command.busy || !navigator.onLine}
              onClick={async () => {
                if (
                  await command.run("restore", {
                    payload_text: backup.payload_text,
                    sha256: backup.sha256,
                  })
                ) {
                  setBackup(null);
                  setNotice("اكتملت الاستعادة دون استبدال السجلات الموجودة.");
                }
              }}
            >
              تأكيد الاستعادة
            </button>
          </>
        )}
      </details>
      <details>
        <summary>استيراد Monthly Supplies من Notion</summary>
        <p>
          استورد ملف المراجعة JSON الناتج من قراءة Notion. لا نكتب إلى Notion
          ولا نستورد مدفوعات أو أرصدة تاريخية آلياً. راجع العملة والمبلغ النهائي؛
          عناصر Visa والديون تحتاج تصنيفاً يدوياً لمنع تكرار الالتزام.
        </p>
        <label>
          ملف مراجعة Notion
          <input
            type="file"
            accept=".json,application/json"
            onChange={async (e) => {
              setError("");
              setRows([]);
              setReviewed(false);
              try {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 2000000) throw Error();
                const data = JSON.parse(await file.text());
                if (
                  data.format !== "my-money-notion-review-v1" ||
                  !Array.isArray(data.rows) ||
                  data.rows.length > 500
                )
                  throw Error();
                setSource(String(data.source_url));
                setRows(
                  data.rows.map((r: ImportRow) => ({
                    source_id: String(r.source_id ?? ""),
                    title: String(r.title ?? ""),
                    amount: String(r.amount ?? ""),
                    month: String(r.month ?? ""),
                    due_date: String(r.due_date ?? ""),
                    kind: ["requirement", "purchase", "income"].includes(r.kind)
                      ? r.kind
                      : "requirement",
                    mode: ["direct", "tracked", "funded"].includes(r.mode)
                      ? r.mode
                      : "direct",
                    priority: [1, 2, 3].includes(Number(r.priority))
                      ? Number(r.priority)
                      : 2,
                    recurring: r.recurring === true,
                    selected: false,
                    source_status: String(r.source_status ?? ""),
                    warning: String(r.warning ?? ""),
                  })),
                );
              } catch {
                setError("ملف مراجعة غير صالح.");
              }
            }}
          />
        </label>
        {rows.map((r, i) => (
          <article className="panel" key={r.source_id}>
            <label>
              اختيار هذا البند
              <input
                type="checkbox"
                checked={r.selected}
                onChange={(e) => patch(i, { selected: e.target.checked })}
              />
            </label>
            <p className="small muted">
              {r.source_status} · {r.warning}
            </p>
            <label>
              العنوان
              <input
                value={r.title}
                maxLength={120}
                onChange={(e) => patch(i, { title: e.target.value })}
              />
            </label>
            <label>
              المبلغ النهائي بالجنيه المصري
              <input
                inputMode="decimal"
                value={r.amount}
                onChange={(e) => patch(i, { amount: e.target.value })}
              />
            </label>
            <label>
              شهر الاستيراد
              <input
                type="month"
                value={r.month}
                onChange={(e) => patch(i, { month: e.target.value })}
              />
            </label>
            <label>
              الاستحقاق
              <input
                type="date"
                value={r.due_date}
                onChange={(e) => patch(i, { due_date: e.target.value })}
              />
            </label>
            <label>
              التصنيف
              <select
                value={r.kind}
                onChange={(e) => patch(i, { kind: e.target.value })}
              >
                <option value="requirement">متطلب</option>
                <option value="purchase">شراء مخطط</option>
                <option value="income">دخل متوقع</option>
              </select>
            </label>
            <label>
              المتابعة
              <select
                value={r.mode}
                onChange={(e) => patch(i, { mode: e.target.value })}
              >
                <option value="direct">مباشر</option>
                <option value="tracked">مظروف متابع</option>
                <option value="funded">مظروف ممول</option>
              </select>
            </label>
            <label>
              الأولوية
              <select
                value={r.priority}
                onChange={(e) => patch(i, { priority: Number(e.target.value) })}
              >
                <option value="1">ضروري</option>
                <option value="2">مهم</option>
                <option value="3">اختياري</option>
              </select>
            </label>
            <label>
              يتكرر شهرياً
              <input
                type="checkbox"
                checked={r.recurring}
                onChange={(e) => patch(i, { recurring: e.target.checked })}
              />
            </label>
          </article>
        ))}
        {rows.length > 0 && (
          <>
            <label>
              راجعت المبالغ كقيم نهائية بعملة EGP، واستبعدت المدفوعات والأرصدة
              التاريخية المكررة
              <input
                type="checkbox"
                checked={reviewed}
                onChange={(e) => setReviewed(e.target.checked)}
              />
            </label>
            <button
              disabled={
                !reviewed ||
                !rows.some((r) => r.selected) ||
                command.busy ||
                !navigator.onLine
              }
              onClick={async () => {
                try {
                  setError("");
                  const normalized = rows
                    .filter((r) => r.selected)
                    .map((r) => ({
                      source_id: r.source_id,
                      title: r.title,
                      amount_minor: parseMoney(r.amount),
                      month: r.month + "-01",
                      due_date: r.due_date,
                      kind: r.kind,
                      mode: r.mode,
                      priority: r.priority,
                      recurring: r.recurring,
                      reviewed: true,
                    }));
                  if (
                    await command.run("stage_import", {
                      source_url: source,
                      currency: "EGP",
                      rows: normalized,
                    })
                  ) {
                    setRows([]);
                    setNotice(
                      "تم حفظ دفعة المراجعة. راجعها ثم اضغط تطبيق لاستيراد البنود فقط.",
                    );
                  }
                } catch {
                  setError("صحح المبالغ قبل حفظ المراجعة.");
                }
              }}
            >
              حفظ دفعة المراجعة
            </button>
          </>
        )}
        <h3>دفعات المراجعة</h3>
        {batches.rows.map((b) => (
          <article className="plan-row" key={b.id}>
            <p>
              {b.rows.length} بند ·{" "}
              {b.state === "applied" ? "تم التطبيق" : "بانتظار التطبيق"} ·{" "}
              {b.created_at.slice(0, 10)}
            </p>
            <details>
              <summary>تفاصيل المراجعة المحفوظة</summary>
              <pre
                dir="ltr"
                style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
              >
                {JSON.stringify(b.rows, null, 2)}
              </pre>
            </details>
            {b.state === "reviewed" && (
              <button
                disabled={command.busy || !navigator.onLine}
                onClick={async () => {
                  if (await command.run("apply_import", { id: b.id }))
                    setNotice(
                      "اكتمل الاستيراد. المصادر المكررة لا تنشئ بنوداً إضافية.",
                    );
                }}
              >
                تطبيق الاستيراد
              </button>
            )}
          </article>
        ))}
      </details>
    </section>
  );
}
