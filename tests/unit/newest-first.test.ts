import { describe, expect, it } from "vitest";
import {
  lastPaymentDate,
  sortNewestFirst,
} from "../../src/lib/financial/recorded-order";
import { splitPayments } from "../../src/lib/financial/payment-list";

describe("newest operation first", () => {
  it("orders by the shown date, then by recorded time on the same day, undated last", () => {
    const rows = [
      { id: "undated" },
      { id: "backdated", d: "2026-12-01", created_at: "2026-12-20T10:00:00Z" },
      { id: "morning", d: "2026-12-10", created_at: "2026-12-10T08:00:00Z" },
      { id: "evening", d: "2026-12-10", created_at: "2026-12-10T18:00:00Z" },
    ];
    expect(sortNewestFirst(rows, (r) => r.d).map((r) => r.id)).toEqual([
      "evening",
      "morning",
      "backdated",
      "undated",
    ]);
    expect(rows[0].id).toBe("undated");
  });
  it("uses the latest payment in force and ignores reversed ones", () => {
    const pay = (payment_date: string, reversed = false) => ({
      series_id: "a",
      payment_date,
      reversed,
    });
    const rows = [
      pay("2026-12-02"),
      pay("2026-12-05"),
      pay("2026-12-09", true),
    ];
    expect(lastPaymentDate(rows, "a")).toBe("2026-12-05");
    expect(lastPaymentDate(rows, "b")).toBeUndefined();
  });
  it("puts the newest purchase first and keeps its installments in due order", () => {
    const row = (id: string, bought: string, due: string, remaining = "1") => ({
      id,
      bought,
      due,
      remaining,
    });
    const result = splitPayments(
      [
        row("old", "2026-11-01", "2026-12-05"),
        row("new-2", "2026-12-10", "2027-02-05"),
        row("new-1", "2026-12-10", "2027-01-05"),
        row("paid-old", "2026-10-01", "2026-11-05", "0"),
        row("paid-new", "2026-10-09", "2026-11-05", "0"),
      ],
      {
        id: (r) => r.id,
        date: (r) => r.due,
        remaining: (r) => r.remaining,
        operation: (r) => r.bought,
      },
    );
    expect(result.unpaid.map((r) => r.id)).toEqual(["new-1", "new-2", "old"]);
    expect(result.completed.map((r) => r.id)).toEqual(["paid-new", "paid-old"]);
  });
  it("orders completed items by when they were paid, not when they were due", () => {
    const result = splitPayments(
      [
        { id: "a", due: "2026-12-25", paid: "2026-12-02" },
        { id: "b", due: "2026-12-01", paid: "2026-12-20" },
      ],
      {
        id: (r) => r.id,
        date: (r) => r.due,
        remaining: () => "0",
        settled: (r) => r.paid,
      },
    );
    expect(result.completed.map((r) => r.id)).toEqual(["b", "a"]);
  });
});
