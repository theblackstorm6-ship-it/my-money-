import { test, expect } from "@playwright/test";
import { salaryFixture, login } from "./salary-fixture";
import { revealControl } from "./disclosure-helpers";
test("four home decisions, optional details and clean forms/settings retain every secondary tool", async ({
  page,
}) => {
  const writes = await salaryFixture(page, {
    notesEnabled: true,
    recurringEnabled: true,
  });
  await login(page);
  await expect(page.locator(".salary-hero h1")).toBeVisible();
  // Credit is a subset of Cash + Debit, so it is never a fourth equal card.
  await expect(page.locator(".home-methods > div")).toHaveCount(3);
  await expect(page.locator(".home-methods")).toContainText("كاش");
  await expect(page.locator(".home-methods")).toContainText("ديبت / فيزا");
  await expect(page.getByText("التزامات الشهر", { exact: true })).toBeVisible();
  await expect(page.locator(".next-payment")).toBeVisible();
  await expect(page.locator(".home-details")).not.toHaveAttribute("open");
  await expect(page.locator(".allocation-panel")).not.toBeVisible();
  await expect(
    page.getByRole("region", { name: "مراجعة الشهر", includeHidden: true }),
  ).not.toBeVisible();
  await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByLabel("اسم البند")).toBeVisible();
  await expect(form.getByLabel("المبلغ · ج.م", { exact: true })).toBeVisible();
  await expect(
    form.getByLabel("تاريخ الاستحقاق", { exact: true }),
  ).toBeVisible();
  await expect(
    form.getByRole("button", { name: "حفظ ومزامنة", exact: true }),
  ).toBeVisible();
  await expect(form.getByLabel("يتكرر كل شهر")).not.toBeVisible();
  await expect(form.getByLabel("ملاحظات (اختياري)")).not.toBeVisible();
  await expect(form.locator(".financial-icon-picker")).not.toBeVisible();
  await revealControl(form.getByLabel("ملاحظات (اختياري)"));
  await form.getByLabel("ملاحظات (اختياري)").fill("ملاحظة اختيارية");
  await form
    .getByRole("button", { name: "إغلاق الإضافة", exact: true })
    .click();
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await expect(page.getByLabel("المظهر")).toBeVisible();
  await expect(page.getByLabel("حجم النص", { exact: true })).toBeVisible();
  await expect(page.getByLabel("اللغة", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "تنزيل نسخة JSON كاملة", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".settings-advanced")).not.toHaveAttribute("open");
  await expect(
    page.getByRole("heading", {
      name: "مراجعة سجلات البطاقات الموجودة",
      includeHidden: true,
    }),
  ).not.toBeVisible();
  await revealControl(
    page.getByLabel("طريقة الدفع الافتراضية", { exact: true }),
  );
  await expect(
    page.getByLabel("طريقة الدفع الافتراضية", { exact: true }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});
test("card primary shows three distinct decisions and one remaining amount per due, audit stays optional", async ({
  page,
}) => {
  const writes = await salaryFixture(page, {
    creditEnabled: true,
    notesEnabled: true,
  });
  await login(page);
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  await expect(
    page.getByTestId("credit-primary").locator(":scope > div"),
  ).toHaveCount(3);
  await expect(page.getByTestId("credit-primary")).toContainText(
    "إجمالي الدين",
  );
  await expect(
    page.locator(".credit-overview > .progressive-details"),
  ).not.toHaveAttribute("open");
  const item = page.locator(".purchase-due").first();
  await expect(item).toHaveAttribute("data-due-id", "installment-due");
  await expect(
    item.getByRole("button", { name: "سداد", exact: true }),
  ).toBeVisible();
  await expect(item.locator("dl")).not.toBeVisible();
  await expect(page.locator(".event-line")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /عرض سجل العمليات/, includeHidden: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await item.getByRole("button", { name: "سداد", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("مبلغ السداد", { exact: true })).toHaveValue(
    "150.00",
  );
  await expect(
    dialog.getByLabel("مبلغ السداد للبند", { exact: true }),
  ).not.toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "معاينة السداد", exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "إغلاق الإضافة", exact: true })
    .click();
  await item.locator("summary").click();
  await expect(item.locator("dl")).toBeVisible();
  expect(writes).toEqual([]);
});
for (const language of ["ar", "en"])
  test(`all tabs at 320px Extra Large ${language} stay readable without financial writes`, async ({
    page,
  }) => {
    const writes = await salaryFixture(page, {
      creditEnabled: true,
      notesEnabled: true,
    });
    await login(page);
    await page.setViewportSize({ width: 320, height: 844 });
    await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
    await page
      .getByLabel("حجم النص", { exact: true })
      .selectOption("extra-large");
    await page.getByLabel("اللغة", { exact: true }).selectOption(language);
    for (const theme of ["light", "dark"]) {
      await page
        .getByLabel(language === "ar" ? "المظهر" : "Appearance", {
          exact: true,
        })
        .selectOption(theme);
      for (const name of language === "ar"
        ? ["الرئيسية", "الميزانية", "البطاقات", "الرغبات"]
        : ["Home", "Budget", "Cards", "Wishlist"]) {
        await page.getByRole("button", { name, exact: true }).click();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        if (!["الرغبات", "Wishlist"].includes(name)) {
          await expect(page.locator(".completed-payments")).toHaveCount(1);
          await expect(page.locator(".completed-payments")).not.toHaveAttribute(
            "open",
          );
          await expect(
            page.locator(".completed-payments > summary"),
          ).toContainText(
            language === "ar" ? "المدفوعات المكتملة" : "Completed Payments",
          );
        }
        for (const button of await page
          .locator(".salary-nav > button:not(.central-add)")
          .all()) {
          expect(
            await button.evaluate((el) => el.scrollWidth <= el.clientWidth),
          ).toBe(true);
        }
        if (theme === "light" && language === "ar")
          await page.screenshot({
            path: `/tmp/my-money-simple-${name}.png`,
            fullPage: true,
          });
      }
      await page
        .getByRole("button", {
          name: language === "ar" ? "الإعدادات" : "Settings",
          exact: true,
        })
        .click();
    }
    await page.reload();
    await expect(
      page.getByLabel(language === "ar" ? "حجم النص" : "Text size", {
        exact: true,
      }),
    ).toHaveValue("extra-large");
    expect(writes).toEqual([]);
  });

test("014 users keep real credit/remaining and correction tools without invented funding totals", async ({
  page,
}) => {
  const writes = await salaryFixture(page, {
    creditEnabled: true,
    homeReady: false,
  });
  await login(page);
  await expect(
    page.locator(".home-methods > div").nth(1).locator("strong"),
  ).toHaveText("—");
  await expect(
    page.locator(".home-methods > div").nth(2).locator("strong"),
  ).toHaveText("—");
  // 300 due, 50 repaid: the unpaid 250 leads, the repayment is explained, and
  // Remaining keeps deducting the full 300 (the repaid 50 left the income too).
  const creditLine = page.getByTestId("home-credit-line");
  await expect(creditLine).toContainText("باقي عليك كريديت الشهر ده");
  await expect(creditLine.locator("strong")).toContainText("٢٥٠");
  await expect(creditLine.locator("small")).toContainText(/اتسدد.*٥٠.*من.*٣٠٠/);
  await expect(page.locator(".salary-hero h1")).toContainText("٧٬٧٠٠");
  await expect(page.getByText(/توزيع الكاش والديبت يحتاج تحديث/)).toBeVisible();
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  await revealControl(
    page.getByRole("button", { name: /عرض سجل العمليات/, includeHidden: true }),
  );
  await expect(
    page.getByRole("button", { name: /عرض سجل العمليات/ }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});

test("an unallocated recorded repayment is explained and allocated, never re-recorded", async ({
  page,
}) => {
  const writes = await salaryFixture(page, {
    creditEnabled: true,
    unallocated: true,
  });
  await login(page);
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  const notice = page.getByTestId("credit-unallocated");
  await expect(notice).toContainText("سداد مسجّل لسه ما اتوزعش");
  await expect(notice).toContainText("١٥٤");
  await notice.getByRole("button", { name: "وزّعه", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByLabel("استخدام سداد مسجّل قبل كده", { exact: true }),
  ).toHaveValue("pay-154");
  expect(writes).toEqual([]);
});

test("each purchase is repaid on its own card, in full or in part, and shows what is left", async ({
  page,
}) => {
  const writes = await salaryFixture(page, { creditEnabled: true });
  await login(page);
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  const purchase = page.locator('.purchase-due[data-due-id="purchase-due"]');
  const progress = purchase.getByTestId("purchase-progress");
  await expect(progress).toContainText("اتدفع");
  await expect(progress).toContainText("٥٠ ج.م");
  await expect(progress).toContainText("الباقي");
  await expect(progress).toContainText("١٠٠ ج.م");
  await expect(
    purchase.getByRole("button", { name: "سداد", exact: true }),
  ).toBeVisible();
  await purchase.getByRole("button", { name: "سداد جزء", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const amount = dialog.getByLabel("مبلغ السداد", { exact: true });
  await expect(amount).toHaveValue("");
  await expect(dialog).toContainText("الباقي");
  await amount.fill("30");
  await expect(amount).toHaveValue("30");
  expect(writes).toEqual([]);
});

test("operations show their own date and the newest comes first", async ({
  page,
}) => {
  await salaryFixture(page, { creditEnabled: true, dated: true });
  await login(page);
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  const dues = page.locator(".unpaid-items .purchase-due");
  await expect(dues.nth(0)).toHaveAttribute("data-due-id", "purchase-due");
  await expect(dues.nth(1)).toHaveAttribute("data-due-id", "installment-due");
  await expect(dues.nth(0).locator(".operation-date")).toHaveText(
    /تاريخ العملية: .*٠٨.*٢٠٢٦/,
  );
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  const planned = page.locator(".unpaid-items .budget-tile");
  await expect(planned.nth(0)).toContainText("شراء اختبار");
  await expect(planned.nth(0)).toContainText(/تاريخ العملية: .*٠٨.*٢٠٢٦/);
  await expect(planned.nth(0)).toContainText("تاريخ الاستحقاق");
  await expect(planned.nth(1)).toContainText("قسط اختبار");
  await page
    .getByRole("button", { name: "سجل مدفوعات الشهر", exact: true })
    .click();
  await expect(page.locator(".paid-line strong")).toHaveText([
    "آخر دفعة",
    "أول دفعة",
    "دفعة بتاريخ قديم",
  ]);
  await expect(page.locator(".paid-line").first()).toContainText(
    "تاريخ العملية",
  );
});
