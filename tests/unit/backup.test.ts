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
