import { revealControl } from "./disclosure-helpers";
import { test, expect } from "@playwright/test";
import { salaryFixture, login } from "./salary-fixture";
import { currentMonth } from "../../src/lib/financial/dates";
import { nextMonth } from "../../src/lib/financial/forecast";
test("salary landing, four tabs, independent months, settings and Arabic mobile shell", async ({
  page,
}) => {
  await salaryFixture(page);
  await login(page);
  await expect(page.getByText("فاضل من الدخل", { exact: true })).toBeVisible();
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

test("bilingual Settings persist direction, black dark mode and payment defaults without financial writes", async ({
  page,
}) => {
  const writes = await salaryFixture(page);
  await login(page);
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("heading", { name: "Settings and data", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Appearance", { exact: true }).selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(
    await page
      .locator("html")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe("rgb(9, 9, 11)");
  await revealControl(
    page.getByLabel("Default payment method", { exact: true }),
  );
  await page
    .getByLabel("Default payment method", { exact: true })
    .selectOption("debit");
  await page.reload();
  await revealControl(
    page.getByLabel("Default payment method", { exact: true }),
  );
  await expect(page.getByLabel("Language", { exact: true })).toHaveValue("en");
  await expect(
    page.getByLabel("Default payment method", { exact: true }),
  ).toHaveValue("debit");
  await page.getByRole("button", { name: "Smart Add", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("What would you like to add?")
    .selectOption("obligation");
  await expect(
    dialog.getByLabel("Payment method", { exact: true }),
  ).toHaveValue("debit");
  await expect(
    dialog.getByRole("option", { name: "Debit card", exact: true }),
  ).toHaveCount(1);
  await expect(
    dialog.getByRole("option", {
      name: "Credit card · single payment",
      exact: true,
    }),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Close Smart Add", exact: true })
    .click();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.getByLabel("Appearance", { exact: true }).selectOption("system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByLabel("Language", { exact: true }).selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(
    page.getByRole("heading", { name: "الإعدادات والبيانات", exact: true }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});
