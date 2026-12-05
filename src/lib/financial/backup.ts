import { t as tr } from "../i18n";
export type BackupEnvelope = {
  format: "my-money-backup-v1";
  payload_text: string;
  sha256: string;
};
export async function checksum(text: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
export async function makeBackup(payload: unknown): Promise<BackupEnvelope> {
  const payload_text = JSON.stringify(payload);
  return {
    format: "my-money-backup-v1",
    payload_text,
    sha256: await checksum(payload_text),
  };
}
export async function verifyBackup(value: unknown) {
  const b = value as BackupEnvelope;
  if (
    b?.format !== "my-money-backup-v1" ||
    typeof b.payload_text !== "string" ||
    (await checksum(b.payload_text)) !== b.sha256
  )
    throw Error(tr("m595"));
  const p = JSON.parse(b.payload_text);
  if (
    ![5, 6, 7, 8, 9, 10, 11, 12, 13, 14].includes(p.schema_version) ||
    !p.tables ||
    !p.user_id
  )
    throw Error(tr("m596"));
  return p;
}
export function csvCell(value: unknown) {
  let s = String(value ?? "");
  if (/^[\s]*[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
export function transactionCsv(transactions: Record<string, unknown>[]) {
  return (
    "\uFEFF" +
    [
      [
        "id",
        "kind",
        "amount_minor",
        "description",
        "created_at",
        "source_id",
        "destination_id",
      ]
        .map(csvCell)
        .join(","),
      ...transactions.map((t) =>
        [
          "id",
          "kind",
          "amount_minor",
          "description",
          "created_at",
          "source_id",
          "destination_id",
        ]
          .map((k) => csvCell(t[k]))
          .join(","),
      ),
    ].join("\r\n")
  );
}
export function download(
  name: string,
  content: string,
  type = "application/json",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
