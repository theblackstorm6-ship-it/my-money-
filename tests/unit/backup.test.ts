import { it, expect } from "vitest";
import {
  makeBackup,
  verifyBackup,
  csvCell,
} from "../../src/lib/financial/backup";
it("backup checksum detects modified financial data", async () => {
  const p = {
    schema_version: 5,
    user_id: "owner",
    tables: { transactions: [] },
  };
  const b = await makeBackup(p);
  expect(await verifyBackup(b)).toEqual(p);
  b.payload_text = b.payload_text.replace("owner", "other");
  await expect(verifyBackup(b)).rejects.toThrow();
});
it("CSV quotes embedded content and prevents spreadsheet formula injection", () => {
  expect(csvCell('=HYPERLINK("bad")')).toBe('"\'=HYPERLINK(""bad"")"');
  expect(csvCell("line,one\nline two")).toBe('"line,one\nline two"');
  expect(csvCell("  +123")).toContain("'");
});

it("version 8 backups preserve archive metadata and older supported backups stay readable", async () => {
  for (const version of [5, 6, 7, 8, 9, 10, 11]) {
    const p = {
      schema_version: version,
      user_id: "owner",
      tables: {
        accounts: [{ archived_at: version === 7 ? "2026-11-18" : null }],
      },
    };
    expect(await verifyBackup(await makeBackup(p))).toEqual(p);
  }
});
