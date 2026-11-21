import { describe, it, expect, afterEach } from "vitest";
import { creditError } from "../../src/lib/financial/creditErrors";
import { setLanguage } from "../../src/lib/i18n";
afterEach(() => setLanguage("ar"));
describe("actionable card validation", () => {
  it("does not display PostgreSQL exception text", () => {
    expect(
      creditError(
        "invalid input syntax for type bigint: private value",
        "22P02",
      ),
    ).not.toMatch(/bigint|private value|PostgreSQL/);
  });
  it("explains stale state instead of overwriting it", () => {
    expect(creditError("CW_STALE", "P0001")).toContain("لم نحفظ");
    setLanguage("en");
    expect(creditError("CW_STALE", "P0001")).toContain("not saved");
  });
  it("distinguishes insufficient credit, overpayment and unknown response", () => {
    setLanguage("en");
    expect(creditError("Insufficient available credit")).toContain(
      "available credit",
    );
    expect(creditError("Payment exceeds outstanding debt")).toContain(
      "current debt",
    );
    expect(creditError("TypeError: Failed to fetch")).toContain(
      "do not create a new transaction",
    );
  });
});
