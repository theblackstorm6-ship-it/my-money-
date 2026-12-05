import { revealControl } from "./disclosure-helpers";
import { test, expect } from "@playwright/test";
import { salaryFixture, login } from "./salary-fixture";
test("Smart Add displays only relevant fields and does not save a cancelled operation", async ({
  page,
}) => {
  const writes = await salaryFixture(page, { withCard: true });
  await login(page);
  await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("ماذا تريد أن تضيف؟").selectOption("obligation");
  await expect(sheet.getByLabel("اسم البند")).toBeVisible();
  await expect(
    sheet.getByLabel("الحساب النقدي / البنكي", { exact: true }),
  ).toHaveCount(0);
  await sheet
    .getByLabel("ماذا تريد أن تضيف؟")
    .selectOption("credit_installment");
  await expect(sheet.getByLabel("عدد الأقساط المستقبلية")).toBeVisible();
  await expect(sheet.getByLabel("رسوم السحب الفعلية")).toHaveCount(0);
  await sheet.getByLabel("ماذا تريد أن تضيف؟").selectOption("salary");
  await expect(sheet.getByLabel("طريقة الدفع")).toHaveCount(0);
  await expect(
    sheet.getByLabel("تاريخ الاستحقاق", { exact: true }),
  ).toBeVisible();
  await sheet
    .getByRole("button", { name: "إغلاق الإضافة", exact: true })
    .click();
  expect(writes).toHaveLength(0);
});
test("legacy browser forecasts stay intact and are not used as synced salary truth", async ({
  page,
}) => {
  const old = { salaryMinor: 990000000, cards: [], operations: [] };
  await page.addInitScript(
    (value) =>
      localStorage.setItem(
        "my-money:salary-forecast:v1",
        JSON.stringify(value),
      ),
    old,
  );
  await salaryFixture(page);
  await login(page);
  await expect(page.locator(".salary-hero h1")).toContainText("٨٬٠٠٠٫٠٠");
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("my-money:salary-forecast:v1")!),
    ),
  ).toEqual(old);
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await revealControl(
    page.getByRole("button", {
      includeHidden: true,
      name: "تنزيل بيانات المتصفح للمراجعة",
    }),
  );
  await expect(
    page.getByRole("button", { name: "تنزيل بيانات المتصفح للمراجعة" }),
  ).toBeVisible();
});

test("zero-card owners see no card warnings or irrelevant Smart Add payment methods", async ({
  page,
}) => {
  await salaryFixture(page);
  await login(page);
  await expect(
    page.getByText("دفعات البطاقات لهذا الشهر", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText(/هناك دين بطاقة/)).toHaveCount(0);
  await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
  await expect(
    page
      .getByRole("dialog")
      .getByLabel("ماذا تريد أن تضيف؟")
      .locator('option[value="credit_advance"]'),
  ).toHaveCount(0);
  await expect(
    page.getByRole("dialog").getByLabel("طريقة الدفع").locator("option"),
  ).toHaveCount(2);
});
