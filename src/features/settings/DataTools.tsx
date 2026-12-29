import { Disclosure } from "../../components/ui/Disclosure";
import { t as tr, formatNumber } from "../../lib/i18n";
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
      setNotice(tr("m505"));
    } catch {
      setError(tr("m506"));
    } finally {
      setExporting(false);
    }
  }
  return (
    <section className="panel">
      <h2>{tr("uxBackup")}</h2>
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
          {tr("m508")}
        </button>
      </div>

      <details>
        <summary>{tr("m511")}</summary>
        <label>
          {tr("m512")}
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
                if (p.user_id !== user) throw Error(tr("m513"));
                setBackup(value);
                setBackupSummary(
                  tr("backupSummary", {
                    accounts: p.tables.accounts.length,
                    transactions: p.tables.transactions.length,
                    version: p.schema_version,
                  }),
                );
              } catch {
                setError(tr("m514"));
              }
            }}
          />
        </label>
        {backup && (
          <>
            <p>{backupSummary}</p>
            <p>{tr("m515")}</p>
            <label>
              {tr("m516")}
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
                  setNotice(tr("m517"));
                }
              }}
            >
              {tr("m518")}
            </button>
          </>
        )}
      </details>
      <Disclosure label={tr("uxAdvancedSettings")}>
        <button
          disabled={exporting || !navigator.onLine}
          onClick={() => void exportData(true)}
        >
          {tr("m509")}
        </button>
        <details>
          <summary>{tr("m519")}</summary>
          <p>{tr("m520")}</p>
          <label>
            {tr("m521")}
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
                      kind: ["requirement", "purchase", "income"].includes(
                        r.kind,
                      )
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
                  setError(tr("m522"));
                }
              }}
            />
          </label>
          {rows.map((r, i) => (
            <article className="panel" key={r.source_id}>
              <label>
                {tr("m523")}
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
                {tr("m057")}
                <input
                  value={r.title}
                  maxLength={120}
                  onChange={(e) => patch(i, { title: e.target.value })}
                />
              </label>
              <label>
                {tr("m524")}
                <input
                  inputMode="decimal"
                  value={r.amount}
                  onChange={(e) => patch(i, { amount: e.target.value })}
                />
              </label>
              <label>
                {tr("m525")}
                <input
                  type="month"
                  value={r.month}
                  onChange={(e) => patch(i, { month: e.target.value })}
                />
              </label>
              <label>
                {tr("m526")}
                <input
                  type="date"
                  value={r.due_date}
                  onChange={(e) => patch(i, { due_date: e.target.value })}
                />
              </label>
              <label>
                {tr("m380")}
                <select
                  aria-label={tr("m380")}
                  value={r.kind}
                  onChange={(e) => patch(i, { kind: e.target.value })}
                >
                  <option value="requirement">{tr("m527")}</option>
                  <option value="purchase">{tr("m109")}</option>
                  <option value="income">{tr("m093")}</option>
                </select>
              </label>
              <label>
                {tr("m528")}
                <select
                  aria-label={tr("m528")}
                  value={r.mode}
                  onChange={(e) => patch(i, { mode: e.target.value })}
                >
                  <option value="direct">{tr("m529")}</option>
                  <option value="tracked">{tr("m082")}</option>
                  <option value="funded">{tr("m083")}</option>
                </select>
              </label>
              <label>
                {tr("m114")}
                <select
                  aria-label={tr("m114")}
                  value={r.priority}
                  onChange={(e) =>
                    patch(i, { priority: Number(e.target.value) })
                  }
                >
                  <option value="1">{tr("m530")}</option>
                  <option value="2">{tr("m531")}</option>
                  <option value="3">{tr("m199")}</option>
                </select>
              </label>
              <label>
                {tr("m532")}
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
                {tr("m533")}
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
                      setNotice(tr("m534"));
                    }
                  } catch {
                    setError(tr("m535"));
                  }
                }}
              >
                {tr("m536")}
              </button>
            </>
          )}
          <h3>{tr("m537")}</h3>
          {batches.rows.map((b) => (
            <article className="plan-row" key={b.id}>
              <p>
                {formatNumber(b.rows.length)} {tr("m538")}{" "}
                {b.state === "applied" ? tr("m539") : tr("m540")} ·{" "}
                {b.created_at.slice(0, 10)}
              </p>
              <details>
                <summary>{tr("m541")}</summary>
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
                      setNotice(tr("m542"));
                  }}
                >
                  {tr("m543")}
                </button>
              )}
            </article>
          ))}
        </details>
      </Disclosure>
    </section>
  );
}
