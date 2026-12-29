import { describe, expect, it } from "vitest";
import { resolveNote, type FinancialNote } from "../../src/lib/financial/notes";
const target = { entity: "salary_rule", id: "recurring" } as const;
const notes: FinancialNote[] = [
  {
    entity: "salary_rule",
    target_id: "recurring",
    effective_from: "2026-12-01",
    scope: "forward",
    notes: "Original\nأصلي",
  },
  {
    entity: "salary_rule",
    target_id: "recurring",
    effective_from: "2027-01-01",
    scope: "month",
    notes: "January only",
  },
  {
    entity: "salary_rule",
    target_id: "recurring",
    effective_from: "2027-02-01",
    scope: "forward",
    notes: "Future",
  },
  {
    entity: "salary_rule",
    target_id: "recurring",
    effective_from: "2027-03-01",
    scope: "month",
    notes: "",
  },
];
describe("historical note resolution", () => {
  it("keeps earlier months and scopes a single occurrence", () => {
    expect(resolveNote(notes, target, "2026-11")).toBe("");
    expect(resolveNote(notes, target, "2026-12")).toBe("Original\nأصلي");
    expect(resolveNote(notes, target, "2027-01")).toBe("January only");
    expect(resolveNote(notes, target, "2027-02")).toBe("Future");
  });
  it("an explicit empty override clears one month without erasing future notes", () => {
    expect(resolveNote(notes, target, "2027-03")).toBe("");
    expect(resolveNote(notes, target, "2027-04")).toBe("Future");
  });
  it("does not mix item identities or note entities", () => {
    expect(resolveNote(notes, { ...target, id: "other" }, "2027-02")).toBe("");
    expect(
      resolveNote(notes, { entity: "account", id: target.id }, "2027-02"),
    ).toBe("");
  });
  it("does not mutate server notes while selecting a monthly view", () => {
    const before = JSON.stringify(notes);
    resolveNote(notes, target, "2027-03");
    expect(JSON.stringify(notes)).toBe(before);
  });
});
