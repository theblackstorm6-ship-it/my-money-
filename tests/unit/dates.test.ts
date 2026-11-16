import { it, expect } from "vitest";
import { cairoDate } from "../../src/lib/financial/dates";
it("uses Cairo winter and summer offsets at financial month boundaries", () => {
  expect(cairoDate(new Date("2026-01-31T22:30:00Z"))).toBe("2026-02-01");
  expect(cairoDate(new Date("2026-07-31T21:30:00Z"))).toBe("2026-08-01");
});
