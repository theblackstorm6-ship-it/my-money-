import { describe, expect, it } from "vitest";
import {
  financialIcons,
  iconId,
  searchIcons,
} from "../../src/lib/financial/icons";
import { likelyDuplicates } from "../../src/lib/financial/duplicates";
import { reviewSummary } from "../../src/lib/financial/monthly-review";
import {
  obligationTemplates,
  templateIcon,
} from "../../src/features/salary-planner/templates";
import type { SalarySnapshot } from "../../src/features/salary-planner/model";
describe("curated financial icon catalogue", () => {
  it("has 150+ meaningful unique icons with persisted IDs within the existing 16-character schema", () => {
    expect(financialIcons.length).toBeGreaterThanOrEqual(150);
    expect(new Set(financialIcons.map((i) => i.name)).size).toBe(
      financialIcons.length,
    );
    expect(new Set(financialIcons.map((i) => i.id)).size).toBe(
      financialIcons.length,
    );
    expect(
      new Set(financialIcons.map((i) => i.category)).size,
    ).toBeGreaterThanOrEqual(12);
    for (const icon of financialIcons) {
      expect(icon.id.length).toBeLessThanOrEqual(16);
      expect(icon.ar).toBeTruthy();
      expect(icon.en).toBeTruthy();
      expect(icon.nodes.length).toBeGreaterThan(0);
      expect(
        icon.nodes.every(([tag]) =>
          [
            "path",
            "circle",
            "rect",
            "line",
            "polyline",
            "polygon",
            "ellipse",
          ].includes(tag as string),
        ),
      ).toBe(true);
    }
  });
  it("searches Arabic without diacritics, English and categories", () => {
    expect(searchIcons("سَيّارة").some((i) => i.name === "car")).toBe(true);
    expect(searchIcons("health").length).toBeGreaterThan(5);
    expect(
      searchIcons("credit card").some((i) => i.name === "credit-card"),
    ).toBe(true);
    expect(searchIcons("not-an-icon")).toEqual([]);
    expect(searchIcons("", "home").every((i) => i.category === "home")).toBe(
      true,
    );
  });
  it("all templates have a persisted, categorized icon and no automatic mutation", () => {
    expect(obligationTemplates).toHaveLength(12);
    for (const t of obligationTemplates) {
      expect(templateIcon(t.id)).toBe(iconId(t.icon));
      expect(templateIcon(t.id)).not.toBe("budget");
    }
  });
});
describe("duplicate advisory", () => {
  const base = {
    id: "old",
    title: "إيجار البيت",
    amount_minor: "10000",
    month: "2026-12-01",
    recurring: true,
  };
  it("normalizes bilingual names while allowing intentional duplicates", () => {
    expect(
      likelyDuplicates({ ...base, id: "new", title: "إِيجار   البيت!" }, [base]),
    ).toHaveLength(1);
    expect(
      likelyDuplicates({ ...base, id: "new", title: "Rent" }, [
        { ...base, title: "RENT" },
      ]),
    ).toHaveLength(1);
  });
  it("never flags the edited record, cancelled records, different amount, month or recurrence", () => {
    for (const changed of [
      { id: "old" },
      { amount_minor: "10001" },
      { month: "2027-01-01" },
      { recurring: false },
    ])
      expect(
        likelyDuplicates({ ...base, id: "new", ...changed }, [base]),
      ).toEqual([]);
    expect(
      likelyDuplicates({ ...base, id: "new" }, [{ ...base, cancelled: true }]),
    ).toEqual([]);
  });
});
it("monthly review counts card dues once and excludes purchases from settlement totals", () => {
  const summary = reviewSummary({
    essential_minor: "100",
    optional_minor: "20",
    card_commitment_minor: "300",
    payments: [
      { source: "salary", amount_minor: "100", reversed: false },
      {
        source: "salary",
        amount_minor: "300",
        card_event_id: "purchase",
        reversed: false,
      },
      {
        source: "credit",
        amount_minor: "50",
        card_event_id: "repay",
        reversed: false,
      },
      { source: "credit", amount_minor: "80", reversed: true },
      { source: "salary", amount_minor: "1000", income: true, reversed: false },
    ],
  } as SalarySnapshot);
  expect(summary).toEqual({ commitments: 420n, paid: 150n, received: 1000n });
});
