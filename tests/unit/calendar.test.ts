import { describe, expect, it } from "vitest";
import {
  monthlyDate,
  monthDistance,
} from "../../src/components/ui/CalendarField";
describe("recurring calendar dates", () => {
  it("clamps days 29–31 without losing the original recurring day", () => {
    expect(monthlyDate("2027-02", 31)).toBe("2027-02-28");
    expect(monthlyDate("2028-02", 31)).toBe("2028-02-29");
    expect(monthlyDate("2027-04", 31)).toBe("2027-04-30");
    expect(monthlyDate("2027-03", 31)).toBe("2027-03-31");
  });
  it("derives cross-year billing offsets from selected dates", () => {
    expect(monthDistance("2026-12-31", "2027-01-10")).toBe(1);
    expect(monthDistance("2026-12-02", "2026-12-25")).toBe(0);
    expect(monthDistance("2026-12-02", "2027-05-25")).toBe(5);
  });
});
