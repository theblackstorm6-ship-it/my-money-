import { describe, expect, it } from "vitest";
import {
  cardAvailable,
  forecastMonth,
  operationDueInMonth,
  statementDueMonth,
} from "../../src/lib/financial/forecast";
const card = {
  id: "card-1",
  name: "Credit",
  limitMinor: 5000000,
  openingAvailableMinor: 3500000,
  statementDay: 20,
  dueDay: 10,
  dueMonthOffset: 1,
};
describe("salary-first forecast", () => {
  it("places purchases after statement close into a later due month", () => {
    expect(statementDueMonth("2026-11-19", 20, 1)).toBe("2026-12");
    expect(statementDueMonth("2026-11-21", 20, 1)).toBe("2027-01");
  });
  it("spreads installments without losing rounding pennies", () => {
    const op = {
      id: "1",
      cardId: "card-1",
      title: "Watch",
      amountMinor: 10001,
      type: "installment" as const,
      date: "2026-11-02",
      periods: 3,
      firstDueMonth: "2026-12",
    };
    expect(
      ["2026-12", "2027-01", "2027-02"].map((m) =>
        operationDueInMonth(op, card, m),
      ),
    ).toEqual([3333, 3333, 3335]);
    expect(operationDueInMonth(op, card, "2027-03")).toBe(0);
  });
  it("changes available credit on purchases and repayments without banking links", () => {
    const ops = [
      {
        id: "1",
        cardId: "card-1",
        title: "Watch",
        amountMinor: 600000,
        type: "installment" as const,
        date: "2026-11-01",
        periods: 6,
      },
      {
        id: "2",
        cardId: "card-1",
        title: "Paid",
        amountMinor: 100000,
        type: "repayment" as const,
        date: "2026-12-01",
        periods: 1,
      },
    ];
    expect(cardAvailable(card, ops)).toBe(3000000);
  });
  it("forecasts recurring obligations without requiring manual monthly rollover", () => {
    const p = {
      id: "1",
      title: "Rent",
      month: "2026-11-01",
      due_date: "2026-11-01",
      kind: "requirement",
      amount_minor: 200000,
      priority: 1,
      recurring: true,
      closed: false,
    };
    const result = forecastMonth("2027-03", [p], [], [], [], 2850000);
    expect(result.required).toBe(200000);
    expect(result.remaining).toBe(2650000);
  });
  it("includes credit dues but avoids adding already paid statement portions", () => {
    const p = {
      id: "1",
      title: "Rent",
      month: "2027-03-01",
      due_date: "2027-03-01",
      kind: "requirement",
      amount_minor: 2400000,
      priority: 1,
      recurring: false,
      closed: false,
    };
    const ops = [
      {
        id: "1",
        cardId: "card-1",
        title: "Watch",
        amountMinor: 900000,
        type: "installment" as const,
        date: "2027-01-01",
        firstDueMonth: "2027-01",
        periods: 6,
      },
      {
        id: "2",
        cardId: "card-1",
        title: "Statement paid",
        amountMinor: 50000,
        type: "repayment" as const,
        date: "2027-03-03",
        firstDueMonth: "2027-03",
        periods: 1,
      },
    ];
    const result = forecastMonth("2027-03", [p], [], [card], ops, 2850000);
    expect(result.cardDue).toBe(150000);
    expect(result.cardOutstanding).toBe(100000);
    expect(result.remaining).toBe(300000);
  });
});

it("keeps distinct same-title requirements and picks the latest recurring version by identity", () => {
  const base = {
    title: "Same name",
    month: "2026-01-01",
    due_date: "2026-01-01",
    kind: "requirement",
    priority: 1,
    recurring: true,
    closed: false,
  };
  const result = forecastMonth(
    "2026-06",
    [
      { ...base, id: "a", series_id: "series-a", amount_minor: 100 },
      { ...base, id: "b", series_id: "series-b", amount_minor: 200 },
      {
        ...base,
        id: "c",
        series_id: "series-a",
        month: "2026-03-01",
        amount_minor: 300,
      },
    ],
    [],
    [],
    [],
    1000,
  );
  expect(result.required).toBe(500);
});
