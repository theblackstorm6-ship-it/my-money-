import { revealControl, openFormOptions } from "./disclosure-helpers";
import { test, expect } from "@playwright/test";
import { salaryFixture, login } from "./salary-fixture";
import { iconId } from "../../src/lib/financial/icons";

test("168 icons search in both languages, template prefills, recent choices and narrow accessible layout", async ({
  page,
}) => {
  const writes = await salaryFixture(page, { notesEnabled: true });
  await login(page);
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page
    .getByLabel("حجم النص", { exact: true })
    .selectOption("extra-large");
  await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
  const modal = page.getByRole("dialog");
  await openFormOptions(modal);
  await modal.getByLabel("ابدأ بقالب جاهز").selectOption("rent");
  await expect(modal.getByLabel("اسم البند")).toHaveValue("إيجار");
  await expect(modal.getByLabel("يتكرر كل شهر")).toBeChecked();
  await expect(modal.getByLabel("طريقة الدفع", { exact: true })).toHaveValue(
    "debit",
  );
  await expect(modal.locator(".financial-icon-picker")).toContainText(
    "تصنيف البند: البيت",
  );
  expect(writes).toEqual([]);
  const search = modal.getByLabel("ابحث عن أيقونة");
  await search.fill("صحة");
  await expect(
    modal.getByRole("button", { name: "صحة القلب", exact: true }),
  ).toBeVisible();
  await search.fill("car");
  await modal.getByRole("button", { name: "سيارة", exact: true }).click();
  await expect(
    modal.getByRole("button", { name: "سيارة", exact: true }).first(),
  ).toHaveAttribute("aria-pressed", "true");
  await search.fill("");
  await expect(modal.getByText("استخدمتها مؤخرًا")).toBeVisible();
  await modal
    .getByLabel("تصنيف الأيقونات", { exact: true })
    .selectOption("education");
  await expect(
    modal.getByRole("button", { name: "مصروفات دراسية", exact: true }),
  ).toBeVisible();
  await page.setViewportSize({ width: 320, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(await modal.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await modal.getByLabel("المبلغ · ج.م", { exact: true }).fill("1000");
  await modal.getByRole("button", { name: "حفظ ومزامنة", exact: true }).click();
  await expect(modal).not.toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].action).toBe("item_create");
  expect(writes[0].data).toMatchObject({
    title: "إيجار",
    emoji: iconId("car"),
    recurring: true,
    payment_channel: "debit",
  });
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await page.getByRole("button", { name: "Smart Add", exact: true }).click();
  await revealControl(modal.getByLabel("Search icons"));
  await modal.getByLabel("Search icons").fill("health");
  await expect(
    modal.getByRole("button", { name: "Heart Pulse", exact: true }),
  ).toBeVisible();
});

test("duplicate advice never writes until explicitly acknowledged and respects editing the candidate", async ({
  page,
}) => {
  const writes = await salaryFixture(page, { notesEnabled: true });
  await login(page);
  await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
  const modal = page.getByRole("dialog");
  await openFormOptions(modal);
  await modal.getByLabel("اسم البند").fill("Notes obligation");
  await modal.getByLabel("المبلغ · ج.م", { exact: true }).fill("2000");
  await revealControl(modal.getByLabel("يتكرر كل شهر"));
  await modal.getByLabel("يتكرر كل شهر").check();
  await modal.getByRole("button", { name: "حفظ ومزامنة", exact: true }).click();
  await expect(modal.getByText(/فيه بند مشابه/)).toBeVisible();
  expect(writes).toHaveLength(0);
  await modal.getByLabel("أؤكد إضافة بند مشابه").check();
  await modal.getByRole("button", { name: "حفظ ومزامنة", exact: true }).click();
  await expect(modal).not.toBeVisible();
  expect(writes).toHaveLength(1);
  await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
  await modal.getByLabel("اسم البند").fill("Notes obligation");
  await modal.getByLabel("المبلغ · ج.م", { exact: true }).fill("2000");
  await revealControl(modal.getByLabel("يتكرر كل شهر"));
  await modal.getByLabel("يتكرر كل شهر").check();
  await modal.getByRole("button", { name: "حفظ ومزامنة", exact: true }).click();
  await expect(modal.getByText(/فيه بند مشابه/)).toBeVisible();
  await modal.getByLabel("المبلغ · ج.م", { exact: true }).fill("2001");
  await modal.getByRole("button", { name: "حفظ ومزامنة", exact: true }).click();
  await expect(modal).not.toBeVisible();
  expect(writes).toHaveLength(2);
});

test("monthly review renders the post-reset empty snapshot without writing demo finances", async ({
  page,
}) => {
  const writes = await salaryFixture(page, { empty: true });
  await login(page);
  const review = page.getByRole("region", {
    name: "مراجعة الشهر",
    exact: true,
    includeHidden: true,
  });
  await revealControl(review);
  await expect(review).toBeVisible();
  await expect(review).toContainText("المخطط منفصل عن الدفع المؤكد");
  for (const value of await review.locator("dd").allTextContents())
    expect(value).toContain("٠٫٠٠");
  expect(writes).toHaveLength(0);
});
