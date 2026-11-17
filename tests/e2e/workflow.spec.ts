import { test, expect } from "@playwright/test";
import { salaryFixture, login } from "./salary-fixture";
import { currentMonth } from "../../src/lib/financial/dates";
import { nextMonth } from "../../src/lib/financial/forecast";
test("salary landing, four tabs, independent months, settings and Arabic mobile shell", async ({
  page,
}) => {
  await salaryFixture(page);
  await login(page);
  await expect(
    page.getByText("هيتبقّى كام من الراتب؟", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("شهر الخطة")).toHaveValue(
    nextMonth(currentMonth()),
  );
  await expect(page.locator(".salary-hero h1")).toContainText("٨٬٠٠٠٫٠٠");
  const month = await page.getByLabel("شهر الخطة").inputValue();
  await page.getByRole("button", { name: "الشهر التالي", exact: true }).click();
  await expect(page.getByLabel("شهر الخطة")).toHaveValue(nextMonth(month));
  for (const [tab, heading] of [
    ["الميزانية", "ميزانية الشهر"],
    ["البطاقات", "بطاقاتك"],
    ["الرغبات", "قائمة الرغبات"],
  ]) {
    await page.getByRole("button", { name: tab, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
  }
  await expect(
    page.getByRole("button", { name: /شهر جديد|ترحيل الشهر/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page.getByLabel("المظهر").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "تسجيل الخروج", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "تسجيل الدخول", exact: true }),
  ).toBeVisible();
});
test("invalid sign-in remains on the existing authenticated boundary", async ({
  page,
}) => {
  await salaryFixture(page, { failLogin: true });
  await login(page);
  await expect(page.getByRole("alert")).toContainText("تعذر تسجيل الدخول");
  await expect(page.getByRole("navigation")).toHaveCount(0);
});
