import { test, expect } from "@playwright/test";
test("Arabic shell clearly explains missing configuration", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("heading", { name: "بداية منظمة لأموالك." }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("لم يتم إعداد الاتصال");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
