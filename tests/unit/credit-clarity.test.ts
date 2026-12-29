import { describe, it, expect } from "vitest";
import { looksLikeCardRepayment } from "../../src/lib/financial/card-repayment-hint";
import { sortByRecorded } from "../../src/lib/financial/recorded-order";

const withCard = {
  profiles: [{ card_id: "c" }] as never[],
  card_commitment_minor: "492333",
};
const item = (title: string, extra: Record<string, unknown> = {}) =>
  ({
    title,
    kind: "obligation",
    method: "cash",
    cancelled: false,
    ...extra,
  }) as never;

describe("card repayment double-count hint", () => {
  it("flags a budget item named like a card repayment when card dues exist", () => {
    expect(looksLikeCardRepayment(item("سداد الفيزا"), withCard)).toBe(true);
    expect(looksLikeCardRepayment(item("Credit card payment"), withCard)).toBe(
      true,
    );
  });
  it("ignores ordinary items, income, credit purchases and months without card dues", () => {
    expect(looksLikeCardRepayment(item("إيجار"), withCard)).toBe(false);
    expect(looksLikeCardRepayment(item("فيزا جديدة"), withCard)).toBe(false);
    expect(
      looksLikeCardRepayment(item("سداد الفيزا", { kind: "income" }), withCard),
    ).toBe(false);
    expect(
      looksLikeCardRepayment(item("سداد الفيزا", { method: "visa" }), withCard),
    ).toBe(false);
    expect(
      looksLikeCardRepayment(
        item("سداد الفيزا", { cancelled: true }),
        withCard,
      ),
    ).toBe(false);
    expect(
      looksLikeCardRepayment(item("سداد الفيزا"), {
        ...withCard,
        card_commitment_minor: "0",
      }),
    ).toBe(false);
  });
});

describe("recorded-time ordering", () => {
  it("puts the newest recorded operation first and never invents a time", () => {
    const rows = [
      { id: "legacy-a" },
      { id: "old", created_at: "2026-12-01T08:00:00Z" },
      { id: "legacy-b", created_at: null },
      { id: "new", created_at: "2026-12-10T18:30:00+02:00" },
    ];
    expect(sortByRecorded(rows).map((r) => r.id)).toEqual([
      "new",
      "old",
      "legacy-a",
      "legacy-b",
    ]);
    expect(rows[0]).toEqual({ id: "legacy-a" });
  });
});
