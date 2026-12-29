import { describe, it, expect } from "vitest";
import {
  completedCommitments,
  upcomingCommitments,
  reviewSummary,
} from "../../src/lib/financial/monthly-review";
import type { SalarySnapshot } from "../../src/features/salary-planner/model";
const fixture = () =>
  ({
    month: "2026-12-01",
    essential_minor: "2177000",
    optional_minor: "0",
    card_commitment_minor: "507733",
    payments: [],
    items: [
      {
        series_id: "income",
        kind: "income",
        method: "cash",
        due_date: "2026-12-01",
        remaining_minor: "1000000",
      },
      {
        series_id: "paid",
        kind: "obligation",
        method: "cash",
        due_date: "2026-12-01",
        remaining_minor: "0",
      },
      {
        series_id: "home",
        kind: "obligation",
        method: "cash",
        due_date: "2026-12-15",
        remaining_minor: "10000",
        title: "Home",
      },
      {
        series_id: "cancelled",
        kind: "obligation",
        method: "cash",
        due_date: "2026-12-02",
        remaining_minor: "10000",
        cancelled: true,
      },
    ],
    credit_dues: [
      {
        id: "credit",
        title: "Card",
        due_date: "2026-12-10",
        remaining_minor: "492333",
      },
    ],
    legacy_schedules: [],
  }) as unknown as SalarySnapshot;
describe("simple home uses existing financial definitions", () => {
  it("keeps exact commitments including the supplied credit example", () => {
    expect(reviewSummary(fixture()).commitments).toBe(2684733n);
  });
  it("selects an unpaid obligation, never an income receipt or cancelled/paid item", () => {
    expect(upcomingCommitments(fixture()).map((i) => i.id)).toEqual([
      "credit",
      "home",
    ]);
  });
  it("does not rewrite the snapshot or remove historical records", () => {
    const data = fixture();
    const before = JSON.stringify(data);
    upcomingCommitments(data);
    reviewSummary(data);
    expect(JSON.stringify(data)).toBe(before);
  });
});

it("Home prioritizes prior-month overdue payments and keeps completed occurrences separate", () => {
  const data = fixture();
  data.overdue = [
    {
      id: "older",
      title: "Overdue",
      due_date: "2026-11-01",
      remaining_minor: "100",
      gross_minor: "100",
      source: "posted",
    },
  ];
  expect(upcomingCommitments(data)[0].id).toBe("older");
  expect(completedCommitments(data).map((i) => i.id)).toEqual(["item:paid"]);
});
