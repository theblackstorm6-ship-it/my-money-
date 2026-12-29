import { afterEach, expect, it } from "vitest";
import {
  t,
  setLanguage,
  getLanguage,
  locale,
  formatDate,
  formatMonth,
  formatNumber,
} from "../../src/lib/i18n";
import messages from "../../src/lib/i18n/messages.json";
import { money } from "../../src/lib/financial/money";
afterEach(() => setLanguage("ar"));
it("every application message has complete Arabic and English text", () => {
  for (const [key, pair] of Object.entries(messages)) {
    expect(pair.ar, key).toBeTruthy();
    expect(pair.en, key).toBeTruthy();
    if (key !== "arabicLanguage")
      expect(pair.en, key).not.toMatch(/[\u0621-\u064a]/);
  }
});
it("language switches localized labels, dates, numbers and exact minor units", () => {
  setLanguage("ar");
  expect(getLanguage()).toBe("ar");
  expect(t("allocation")).toBe("توزيع المرتب");
  expect(formatNumber(123)).toBe("١٢٣");
  expect(money(12345)).toContain("١٢٣");
  setLanguage("en");
  expect(locale()).toBe("en-EG");
  expect(t("allocation")).toBe("Salary Allocation");
  expect(formatMonth("2026-12")).toContain("December");
  expect(formatDate("2026-12-01")).toContain("2026");
  expect(money(12345)).toContain("123.45");
});
