import { describe, it, expect } from "vitest";
import { parseMoney, MAX_MINOR } from "../../src/lib/financial/money";
describe("integer minor units", () => {
  it.each([
    ["0", 0],
    ["0.01", 1],
    ["1.1", 110],
    ["1234.56", 123456],
    ["١٢٫٣٤", 1234],
    ["10000000000", MAX_MINOR],
  ])("parses %s exactly", (input, result) =>
    expect(parseMoney(input)).toBe(result),
  );
  it.each([
    "-1",
    "1.001",
    "NaN",
    "Infinity",
    "1e3",
    "",
    "1,000",
    "10000000000.01",
  ])("rejects invalid amount %s", (input) =>
    expect(() => parseMoney(input)).toThrow(),
  );
});
import { money } from "../../src/lib/financial/money";
it("formats balances beyond JS safe integer range without losing minor units", () => {
  expect(money(900719925474099301n)).toContain("٩٬٠٠٧٬١٩٩٬٢٥٤٬٧٤٠٬٩٩٣٫٠١");
  expect(money(-1n)).toContain("٠٫٠١");
  expect(money(-1n)).toContain("-");
});
