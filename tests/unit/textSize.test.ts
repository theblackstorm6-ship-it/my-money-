import { describe, expect, it } from "vitest";
import { parseTextSize } from "../../src/lib/textSize";
describe("readability preference", () => {
  it("defaults safely to Large when absent, invalid, or from an older release", () => {
    for (const value of [null, undefined, "", "unknown", 17, {}])
      expect(parseTextSize(value)).toBe("large");
  });
  it("accepts all three supported sizes", () => {
    for (const value of ["normal", "large", "extra-large"] as const)
      expect(parseTextSize(value)).toBe(value);
  });
});
