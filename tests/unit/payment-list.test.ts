import { describe, it, expect } from "vitest";
import { splitPayments } from "../../src/lib/financial/payment-list";
const fields = {
  id: (i: Row) => i.id,
  date: (i: Row) => i.date,
  remaining: (i: Row) => i.remaining,
  inactive: (i: Row) => !!i.cancelled,
};
type Row = {
  id: string;
  date?: string;
  remaining: string;
  cancelled?: boolean;
};
describe("unpaid-first presentation", () => {
  it("keeps partial and unpaid, oldest overdue before nearest future, missing dates last with stable ties", () => {
    const rows: Row[] = [
      { id: "paid", date: "2026-12-01", remaining: "0" },
      { id: "future", date: "2027-01-01", remaining: "100" },
      { id: "b", date: "2026-12-05", remaining: "15" },
      { id: "old", date: "2026-11-01", remaining: "100" },
      { id: "a", date: "2026-12-05", remaining: "1" },
      { id: "unknown", remaining: "1" },
    ];
    const before = JSON.stringify(rows);
    const result = splitPayments(rows, fields);
    expect(result.unpaid.map((i) => i.id)).toEqual([
      "old",
      "a",
      "b",
      "future",
      "unknown",
    ]);
    expect(result.completed.map((i) => i.id)).toEqual(["paid"]);
    expect(JSON.stringify(rows)).toBe(before);
  });
  it("does not mark cancellations as paid", () => {
    expect(
      splitPayments(
        [{ id: "cancelled", remaining: "0", cancelled: true }],
        fields,
      ),
    ).toEqual({
      unpaid: [],
      completed: [],
      inactive: [{ id: "cancelled", remaining: "0", cancelled: true }],
    });
  });
  it("payment and reversal reclassify from the next backend snapshot without local paid state", () => {
    expect(
      splitPayments([{ id: "x", remaining: "0" }], fields).completed,
    ).toHaveLength(1);
    expect(
      splitPayments([{ id: "x", remaining: "5" }], fields).unpaid,
    ).toHaveLength(1);
  });
  it("treats installments and recurring months independently", () => {
    const result = splitPayments(
      [
        { id: "installment-1", remaining: "0" },
        { id: "installment-2", remaining: "200" },
        { id: "series:dec", remaining: "0" },
        { id: "series:jan", remaining: "200" },
      ],
      fields,
    );
    expect(result.completed.map((i) => i.id)).toEqual([
      "installment-1",
      "series:dec",
    ]);
    expect(result.unpaid.map((i) => i.id)).toEqual([
      "installment-2",
      "series:jan",
    ]);
  });
  it("handles empty data and integer amounts beyond safe JS numbers", () => {
    expect(splitPayments([], fields).unpaid).toEqual([]);
    expect(
      splitPayments([{ id: "big", remaining: "9007199254740993" }], fields)
        .unpaid,
    ).toHaveLength(1);
  });
});
