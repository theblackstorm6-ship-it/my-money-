// Real database + PostgREST. Only Supabase's login HTTP response uses a synthetic local identity.
import { test, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { verifyBackup } from "../../src/lib/financial/backup";
import { nextMonth } from "../../src/lib/financial/forecast";
const uid = "11111111-1111-4111-8111-111111111111";
const enc = (x: unknown) =>
  Buffer.from(JSON.stringify(x)).toString("base64url");
const header = enc({ alg: "HS256", typ: "JWT" }),
  payload = enc({
    role: "authenticated",
    sub: uid,
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
const token =
  header +
  "." +
  payload +
  "." +
  createHmac("sha256", "salary-live-test-only-secret-0000000000000000")
    .update(header + "." + payload)
    .digest("base64url");
test("salary-first product with real persisted monthly payments, credit, scenarios, refunds and backup", async ({
  page,
}, testInfo) => {
  const errors: string[] = [];
  let loseNextResponse = false;
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.route("https://fixture.supabase.co/**", async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/auth/"))
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          access_token: token,
          refresh_token: "synthetic-local-only",
          expires_in: 3600,
          token_type: "bearer",
          user: {
            id: uid,
            email: "local@example.test",
            app_metadata: {},
            user_metadata: {},
            role: "authenticated",
            aud: "authenticated",
            created_at: new Date().toISOString(),
          },
        }),
      });
    const path = u.pathname.replace(/^\/rest\/v1/, "");
    const r = await route.fetch({
      url: process.env.SALARY_API_BASE + path + u.search,
    });
    if (loseNextResponse && path === "/rpc/salary_command") {
      loseNextResponse = false;
      return route.abort("failed"); // Server committed; client never received confirmation.
    }
    return route.fulfill({ response: r });
  });
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("local@example.test");
  await page.getByLabel("كلمة المرور").fill("synthetic-login");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await expect(
    page.getByText("هيتبقّى كام من الراتب؟", { exact: true }),
  ).toBeVisible();
  const month = await page.getByLabel("شهر الخطة").inputValue();
  expect(month).toMatch(/^\d{4}-\d{2}$/);
  const dialog = () => page.getByRole("dialog");
  async function add(type: string) {
    await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
    await dialog().getByLabel("ماذا تريد أن تضيف؟").selectOption(type);
  }
  async function save() {
    await dialog()
      .getByRole("button", { name: "حفظ ومزامنة", exact: true })
      .click();
    await expect(dialog()).not.toBeVisible();
  }
  await add("account");
  await dialog().getByLabel("اسم الحساب").fill("نقدي اختبار");
  await dialog().getByLabel("الرصيد الافتتاحي").fill("5000");
  await dialog().getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(dialog()).not.toBeVisible();
  await page.getByRole("button", { name: "ضبط الراتب", exact: true }).click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("10000");
  await save();
  await add("obligation");
  await dialog().getByLabel("العنوان", { exact: true }).fill("إيجار اختبار");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("2000");
  await dialog().getByLabel("يتكرر كل شهر").check();
  await dialog()
    .getByLabel("ملاحظات (اختياري)", { exact: true })
    .fill("ملاحظة أصلية\nOriginal note\nThird line\nFourth line");
  await save();
  await add("credit_configure");
  await dialog()
    .getByLabel("اسم البطاقة", { exact: true })
    .fill("بطاقة اختبار");
  await dialog().getByLabel("البنك", { exact: true }).fill("بنك اختبار");
  await dialog().getByLabel("الحد الائتماني").fill("10000");
  await dialog().getByLabel("المتاح حالياً").fill("8000");
  await dialog().getByLabel("يوم قفل الكشف").fill("31");
  await dialog()
    .getByLabel("استحقاق الدين الافتتاحي")
    .fill(month + "-10");
  await save();
  await add("credit_purchase");
  await dialog().getByLabel("العنوان", { exact: true }).fill("شراء اختبار");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("300");
  await save();
  await expect(page.locator(".salary-hero h1")).toContainText("٥٬٧٠٠٫٠٠");
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  const rent = page
    .locator(".budget-tile")
    .filter({ has: page.getByRole("heading", { name: "إيجار اختبار" }) });
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(rent.locator(".note-text")).toContainText("Original note");
  await rent.getByRole("button", { name: "عرض المزيد", exact: true }).click();
  await expect(rent.locator(".note-text")).toHaveClass(/expanded/);
  await rent.getByRole("button", { name: "عرض أقل", exact: true }).click();
  await rent
    .getByRole("button", { name: "تعديل الملاحظات", exact: true })
    .click();
  await dialog()
    .getByLabel("ملاحظات (اختياري)", { exact: true })
    .fill("هذا الشهر فقط\nThis month only");
  await dialog().getByLabel("تطبيق الملاحظات على").selectOption("month");
  await dialog()
    .getByRole("button", { name: "حفظ الملاحظات", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  await expect(rent.locator(".note-text")).toContainText("This month only");
  await page.reload();
  await expect(rent.locator(".note-text")).toContainText("This month only");
  await page.getByLabel("شهر الخطة").fill(nextMonth(month));
  await expect(rent.locator(".note-text")).toContainText("Original note");
  await rent
    .getByRole("button", { name: "تعديل الملاحظات", exact: true })
    .click();
  await dialog()
    .getByLabel("ملاحظات (اختياري)", { exact: true })
    .fill("Future note");
  await dialog().getByLabel("تطبيق الملاحظات على").selectOption("forward");
  await dialog()
    .getByRole("button", { name: "حفظ الملاحظات", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  await page.getByLabel("شهر الخطة").fill(nextMonth(nextMonth(month)));
  await expect(rent.locator(".note-text")).toHaveText("Future note");
  await page.getByLabel("شهر الخطة").fill(month);
  await expect(rent.locator(".note-text")).toContainText("This month only");
  await rent
    .getByRole("button", { name: "تعديل الملاحظات", exact: true })
    .click();
  await dialog().getByLabel("ملاحظات (اختياري)", { exact: true }).fill("");
  await dialog()
    .getByRole("button", { name: "حفظ الملاحظات", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  await expect(rent.locator(".note-text")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await rent.getByRole("button", { name: "تسجيل الدفع", exact: true }).click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("500");
  await dialog()
    .getByRole("button", { name: "تأكيد الدفع / الاستلام", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  await expect(rent).toContainText("١٬٥٠٠٫٠٠");
  await page.getByRole("button", { name: "الرئيسية", exact: true }).click();
  await page
    .getByRole("button", { name: "الدخل والراتب", exact: true })
    .click();
  const salary = page
    .locator(".budget-tile")
    .filter({ has: page.getByRole("heading", { name: "الراتب الأساسي" }) });
  await salary
    .getByRole("button", { name: "تأكيد الاستلام", exact: true })
    .click();
  await dialog().getByLabel("المبلغ المستلم فعلياً").fill("10500");
  await dialog()
    .getByRole("button", { name: "تأكيد الدفع / الاستلام", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  await page.getByRole("button", { name: "تم الدفع", exact: true }).click();
  await page
    .locator(".paid-line")
    .filter({ hasText: "إيجار اختبار" })
    .getByRole("button", { name: "عكس الدفع" })
    .click();
  await expect(
    page.locator(".paid-line").filter({ hasText: "إيجار اختبار" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "الرئيسية", exact: true }).click();
  await expect(page.locator(".salary-hero h1")).toContainText("٦٬٢٠٠٫٠٠");
  await add("wish_create");
  await dialog().getByLabel("العنوان", { exact: true }).fill("رغبة اختبار");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("1200");
  await save();
  await expect(page.locator(".salary-hero h1")).toContainText("٦٬٢٠٠٫٠٠");
  await page.getByRole("button", { name: "الرغبات", exact: true }).click();
  await page.getByRole("button", { name: "جرّب الأثر", exact: true }).click();
  await page.getByLabel("طريقة الشراء").selectOption("credit");
  await page.getByLabel("عدد الأقساط التجريبية").fill("4");
  await page
    .getByRole("button", { name: "حساب الأثر دون حفظ", exact: true })
    .click();
  await expect(page.locator(".scenario-result")).toContainText(
    nextMonth(month),
  );
  await page
    .getByRole("button", { name: "إغلاق التجربة", exact: true })
    .click();
  await page
    .getByRole("button", { name: "اعتماد في " + month, exact: true })
    .click();
  await expect(
    page.getByText("معتمد في " + month, { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  await page.getByRole("button", { name: "سداد البطاقة", exact: true }).click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("500");
  await dialog()
    .getByLabel("الحساب النقدي / البنكي", { exact: true })
    .selectOption({ label: "نقدي اختبار" });
  await save();
  await page
    .locator(".event-line")
    .filter({ hasText: "شراء اختبار" })
    .getByRole("button", { name: "استرداد", exact: true })
    .click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("100");
  await save();
  await page.getByRole("button", { name: "الرئيسية", exact: true }).click();
  await expect(page.locator(".salary-hero h1")).toContainText("٥٬١٠٠٫٠٠");
  await page.reload();
  await expect(page.locator(".salary-hero h1")).toContainText("٥٬١٠٠٫٠٠");
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  await page
    .locator(".budget-tile")
    .filter({ hasText: "إيجار اختبار" })
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("2200");
  await dialog().getByLabel("تطبيق التعديل").selectOption("forward");
  await save();
  await page.getByRole("button", { name: "الشهر التالي", exact: true }).click();
  await expect(
    page.locator(".budget-tile").filter({ hasText: "إيجار اختبار" }),
  ).toContainText("٢٬٢٠٠٫٠٠");
  await page.getByRole("button", { name: "الشهر السابق", exact: true }).click();
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page.getByLabel("المظهر").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const downloading = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "تنزيل نسخة JSON كاملة", exact: true })
    .click();
  const download = await downloading;
  const path = testInfo.outputPath("synthetic-salary-backup.json");
  await download.saveAs(path);
  const backup = JSON.parse(await readFile(path, "utf8"));
  const restored = await verifyBackup(backup);
  expect(restored.schema_version).toBe(11);
  expect(restored.tables.credit_profiles).toHaveLength(1);
  expect(restored.tables.salary_rules.length).toBeGreaterThan(1);
  await page.getByText("استعادة نسخة مع مراجعة", { exact: true }).click();
  await page.getByLabel("ملف النسخة", { exact: true }).setInputFiles(path);
  await page.getByLabel("راجعت النسخة وأوافق على إضافتها").check();
  await page
    .getByRole("button", { name: "تأكيد الاستعادة", exact: true })
    .click();
  await expect(
    page.getByText("اكتملت الاستعادة دون استبدال السجلات الموجودة.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "الرئيسية", exact: true }).click();
  await expect(page.locator(".salary-hero h1")).toContainText("٤٬٩٠٠٫٠٠");
  await page.getByRole("button", { name: /هامش الأمان .*تعديل/ }).click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("50");
  loseNextResponse = true;
  await dialog()
    .getByRole("button", { name: "حفظ ومزامنة", exact: true })
    .click();
  await expect(
    dialog().getByRole("button", { name: "حفظ ومزامنة", exact: true }),
  ).toBeEnabled();
  await page.reload();
  await expect(page.locator(".salary-hero h1")).toContainText("٤٬٩٠٠٫٠٠");
  await page
    .getByRole("button", { name: "فحص العملية السابقة", exact: true })
    .click();
  await expect(
    page.getByText("تأكد الحفظ على الخادم. تم تحديث البيانات.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "فحص العملية السابقة", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".hero-safe strong")).toContainText("٤٬٨٥٠٫٠٠");
  await page
    .getByRole("button", { name: "الدخل والراتب", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "الدخل والراتب", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".income-breakdown")).toContainText("١٠٬٠٠٠٫٠٠");
  await page.getByRole("button", { name: "الشهر التالي", exact: true }).click();
  const salaryTile = page.locator(".budget-tile").filter({
    has: page.getByRole("heading", { name: "الراتب الأساسي", exact: true }),
  });
  await salaryTile.getByRole("button", { name: "تعديل", exact: true }).click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("28000");
  await dialog().getByLabel("تطبيق التعديل").selectOption("forward");
  await save();
  await add("income");
  await dialog().getByLabel("نوع الدخل").selectOption("additional");
  await dialog().getByLabel("العنوان", { exact: true }).fill("دخل إضافي 4000");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("4000");
  await dialog().getByLabel("يتكرر كل شهر").check();
  await save();
  await expect(page.locator(".income-breakdown")).toContainText("٣٢٬٠٠٠٫٠٠");
  const extra = page.locator(".budget-tile").filter({
    has: page.getByRole("heading", { name: "دخل إضافي 4000", exact: true }),
  });
  await extra
    .getByRole("button", { name: "إلغاء هذا الشهر", exact: true })
    .click();
  await expect(extra).toContainText("متوقف");
  await expect(page.locator(".income-breakdown")).toContainText("٢٨٬٠٠٠٫٠٠");
  await page.getByRole("button", { name: "الشهر التالي", exact: true }).click();
  await expect(extra).toBeVisible();
  await extra
    .getByRole("button", { name: "إيقاف من هذا الشهر", exact: true })
    .click();
  await expect(extra).toContainText("متوقف");
  await salaryTile
    .getByRole("button", { name: "تأكيد الاستلام", exact: true })
    .click();
  await dialog().getByLabel("المبلغ المستلم فعلياً").fill("28000");
  await dialog()
    .getByRole("button", { name: "تأكيد الدفع / الاستلام", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  const receipt = page
    .locator(".paid-line")
    .filter({ hasText: "الراتب الأساسي" });
  await receipt.getByRole("button", { name: "تعديل", exact: true }).click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("27500");
  await save();
  await expect(page.locator(".income-breakdown")).toContainText("٢٧٬٥٠٠٫٠٠");
  await expect(page.locator(".income-breakdown")).toContainText("٢٨٬٠٠٠٫٠٠");
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page.getByLabel("إخفاء البطاقات من التنقل الرئيسي").check();
  await expect(
    page.getByLabel("إخفاء البطاقات من التنقل الرئيسي"),
  ).toBeEnabled();
  await expect(
    page
      .getByRole("navigation")
      .getByRole("button", { name: "البطاقات", exact: true }),
  ).toHaveCount(0);
  await expect(
    page
      .getByRole("navigation")
      .getByRole("button", { name: "الدخل", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "إضافة ذكية", exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await expect(
    page.getByLabel("إخفاء البطاقات من التنقل الرئيسي"),
  ).toBeChecked();
  await page.getByLabel("إخفاء البطاقات من التنقل الرئيسي").uncheck();
  await expect(
    page.getByLabel("إخفاء البطاقات من التنقل الرئيسي"),
  ).toBeEnabled();
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  await page
    .getByText("إعدادات البطاقة والرصيد الافتتاحي", { exact: true })
    .evaluate((el) => {
      (el.parentElement as HTMLDetailsElement).open = true;
    });
  await page
    .getByRole("button", { name: "إغلاق / حذف البطاقة", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("صفِّ رصيد البطاقة");
  await add("credit_configure");
  await dialog()
    .getByLabel("اسم البطاقة", { exact: true })
    .fill("بطاقة صفرية للحذف");
  await dialog().getByLabel("الحد الائتماني").fill("1000");
  await dialog().getByLabel("المتاح حالياً").fill("1000");
  await save();
  await page
    .locator(".bank-card")
    .filter({ hasText: "بطاقة صفرية للحذف" })
    .click();
  await page
    .getByText("إعدادات البطاقة والرصيد الافتتاحي", { exact: true })
    .evaluate((el) => {
      (el.parentElement as HTMLDetailsElement).open = true;
    });
  await page
    .getByRole("button", { name: "إغلاق / حذف البطاقة", exact: true })
    .click();
  await expect(
    page.locator(".bank-card").filter({ hasText: "بطاقة صفرية للحذف" }),
  ).toHaveCount(0);
  await add("wish_create");
  await dialog().getByLabel("العنوان", { exact: true }).fill("رغبة للحذف");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("10");
  await save();
  await page.getByRole("button", { name: "الرغبات", exact: true }).click();
  const unwanted = page
    .locator(".wishlist-tile")
    .filter({ hasText: "رغبة للحذف" });
  await unwanted
    .getByRole("button", { name: "حذف الرغبة", exact: true })
    .click();
  await expect(unwanted).toHaveCount(0);
  await page
    .locator(".wishlist-tile")
    .filter({ hasText: "رغبة اختبار" })
    .getByRole("button", { name: "تعديل الرغبة", exact: true })
    .click();
  await dialog().getByLabel("العنوان", { exact: true }).fill("رغبة معدلة");
  await save();
  await expect(
    page.locator(".wishlist-tile").filter({ hasText: "رغبة معدلة" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "الرئيسية", exact: true }).click();
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page
    .getByText("الحسابات والسجل المحاسبي السابق", { exact: true })
    .click();
  await page.getByText("إضافة دين / مستحق / تقسيط", { exact: true }).click();
  const legacyForm = page.getByRole("form", {
    name: "إضافة التزام",
    exact: true,
  });
  await legacyForm
    .getByLabel("العنوان", { exact: true })
    .fill("قسط قديم للتصحيح");
  await legacyForm
    .getByRole("combobox", { name: "نوع الالتزام", exact: true })
    .selectOption("installment");
  await legacyForm.getByLabel("إجمالي أصل الدين أو القسط").fill("60");
  await legacyForm.getByLabel("عدد الدفعات الشهرية").fill("2");
  await legacyForm.getByLabel("رصيد سابق موجود").click();
  await legacyForm
    .getByRole("button", { name: "حفظ الالتزام وجدوله", exact: true })
    .click();
  const oldContract = page
    .locator(".due-line")
    .filter({ has: page.getByText("قسط قديم للتصحيح", { exact: true }) });
  await oldContract.getByRole("button", { name: "تعديل", exact: true }).click();
  await dialog().getByLabel("العنوان", { exact: true }).fill("قسط مصحح");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("80");
  await save();
  const correctedContract = page
    .locator(".due-line")
    .filter({ has: page.getByText("قسط مصحح", { exact: true }) });
  await correctedContract
    .getByRole("button", { name: "إلغاء", exact: true })
    .click();
  await expect(correctedContract).toHaveCount(0);
  await page
    .getByRole("button", { name: "قيد نقدي / تحويل بين الحسابات", exact: true })
    .click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("5");
  await dialog().getByLabel("وصف اختياري").fill("مصروف مستقل للتصحيح");
  await dialog().getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(dialog()).not.toBeVisible();
  const independent = page
    .locator(".transaction")
    .filter({ hasText: "مصروف مستقل للتصحيح" });
  await independent
    .getByRole("button", { name: "تعديل القيد المستقل", exact: true })
    .click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("6");
  await dialog().getByLabel("وصف القيد").fill("مصروف مستقل مصحح");
  await save();
  const independentCorrected = page.locator(".transaction").filter({
    has: page.locator("strong").filter({ hasText: /^مصروف مستقل مصحح/ }),
  });
  await independentCorrected
    .getByRole("button", { name: "إلغاء القيد المستقل", exact: true })
    .click();
  await expect(independentCorrected).toContainText("معكوس");
  await page.getByRole("button", { name: "الرئيسية", exact: true }).click();
  // A fully paid association contribution remains manageable; stop only future plans.
  await add("contribution");
  await dialog()
    .getByLabel("العنوان", { exact: true })
    .fill("مساهمة شهرية عادية");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("80");
  await save();
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  await page.getByRole("button", { name: /^المطلوب دفعه/ }).click();
  const contribution = page.locator(".budget-tile").filter({
    has: page.getByRole("heading", {
      name: "مساهمة شهرية عادية",
      exact: true,
    }),
  });
  await contribution
    .getByRole("button", { name: "تسجيل الدفع", exact: true })
    .click();
  await dialog()
    .getByRole("button", { name: "تأكيد الدفع / الاستلام", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  await expect(contribution).toContainText("تم الدفع");
  await contribution
    .getByRole("button", { name: "إيقاف من هذا الشهر", exact: true })
    .click();
  await expect(contribution).toContainText("المؤكد محفوظ");
  await page.getByLabel("شهر الخطة").fill(nextMonth(month));
  await expect(contribution).toContainText("متوقف");
  await expect(
    contribution.getByRole("button", { name: "تسجيل الدفع", exact: true }),
  ).toHaveCount(0);
  await contribution
    .getByRole("button", { name: "إعادة هذا الشهر فقط", exact: true })
    .click();
  await expect(
    contribution.getByRole("button", { name: "تسجيل الدفع", exact: true }),
  ).toBeVisible();
  await contribution
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("90");
  await dialog().getByLabel("تطبيق التعديل").selectOption("month");
  await save();
  await expect(contribution).toContainText("٩٠٫٠٠");
  await contribution
    .getByRole("button", { name: "إلغاء هذا الشهر", exact: true })
    .click();
  await expect(contribution).toContainText("متوقف");
  await page.getByLabel("شهر الخطة").fill(nextMonth(nextMonth(month)));
  await expect(contribution).toContainText("متوقف");
  await page.getByLabel("شهر الخطة").fill(month);
  await page.getByRole("button", { name: "تم الدفع", exact: true }).click();
  await expect(
    page.locator(".paid-line").filter({ hasText: "مساهمة شهرية عادية" }),
  ).toContainText("٨٠٫٠٠");
  await page.getByRole("button", { name: "الرئيسية", exact: true }).click();
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page
    .getByText("الحسابات والسجل المحاسبي السابق", { exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "التقارير والتوقعات", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("المتاح من راتب الشهر بأمان", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("شهر التقرير").fill(month);
  await expect(
    page.getByRole("table").filter({
      has: page
        .locator("caption")
        .filter({ hasText: "خطة الراتب مقابل الفعلي المحاسبي" }),
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "الرئيسية", exact: true }).click();
  await add("account");
  await dialog().getByLabel("اسم الحساب").fill("بنك اختبار التوزيع");
  await dialog().getByLabel("نوع الحساب").selectOption("bank");
  await dialog().getByLabel("الرصيد الافتتاحي").fill("1000");
  await dialog().getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(dialog()).not.toBeVisible();
  await add("obligation");
  await dialog()
    .getByLabel("العنوان", { exact: true })
    .fill("دفع كاش وخصم مباشر");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("200");
  await dialog()
    .getByLabel("طريقة الدفع", { exact: true })
    .selectOption("split");
  await dialog().getByLabel("الجزء النقدي المخطط").fill("80");
  await save();
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  await page.getByRole("button", { name: /^المطلوب دفعه/ }).click();
  const split = page.locator(".budget-tile").filter({
    has: page.getByRole("heading", {
      name: "دفع كاش وخصم مباشر",
      exact: true,
    }),
  });
  await split.getByRole("button", { name: "تسجيل الدفع", exact: true }).click();
  await dialog().getByLabel("المبلغ النقدي", { exact: true }).fill("80");
  await dialog().getByLabel("مبلغ بطاقة الخصم", { exact: true }).fill("120");
  await dialog()
    .getByRole("button", { name: "تأكيد الدفع / الاستلام", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  await expect(split).toContainText("تم الدفع");
  await page.getByRole("button", { name: "الرئيسية", exact: true }).click();
  const beforeWithdrawal = await page.locator(".salary-hero h1").innerText();
  await page
    .getByRole("button", { name: "سحب من البنك إلى الكاش", exact: true })
    .click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("100");
  await save();
  await expect(page.locator(".salary-hero h1")).toHaveText(beforeWithdrawal);
  await expect(
    page.getByRole("region", { name: "توزيع المرتب", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("salary-home.png"),
    fullPage: true,
  });
});
