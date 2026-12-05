import { afterEach, describe, expect, it } from "vitest";
import { formatDate, formatRecordedTime, setLanguage } from "../../src/lib/i18n";
import { creditError } from "../../src/lib/financial/creditErrors";
afterEach(() => setLanguage("ar"));
describe("credit audit readability", () => {
  it("does not invent a time for date-only legacy records or missing timestamps", () => {
    setLanguage("en");
    expect(formatRecordedTime("2020-01-02")).toBe(formatDate("2020-01-02"));
    expect(formatRecordedTime(null)).toBe("—");
    expect(formatRecordedTime("invalid timestamp")).toBe("—");
  });
  it("displays the Cairo date and clock across a UTC midnight boundary", () => {
    setLanguage("en");
    const text = formatRecordedTime("2020-01-01T22:30:00Z");
    expect(text).toContain("2");
    expect(text).toContain("12:30");
  });
  it("explains how to correct an allocated payment without silent redistribution", () => {
    setLanguage("en");
    expect(creditError("PA_PAYMENT_CORRECTION")).toContain("reverse");
    expect(creditError("PA_BEFORE_PURCHASE")).toContain("before the purchase");
  });
});
