import { revealControl } from "./disclosure-helpers";
import { test, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
import { cairoDate } from "../../src/lib/financial/dates";
const uid = "22222222-2222-4222-8222-222222222222";
const enc = (v: unknown) =>
  Buffer.from(JSON.stringify(v)).toString("base64url");
const h = enc({ alg: "HS256", typ: "JWT" }),
  p = enc({
    role: "authenticated",
    sub: uid,
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
const token =
  h +
  "." +
  p +
  "." +
  createHmac("sha256", "salary-live-test-only-secret-0000000000000000")
    .update(h + "." + p)
    .digest("base64url");
test("real credit purchase/edit/cancel, protected statement corrections, installments, actual payments and retry persist", async ({
  page,
}) => {
  const today = cairoDate();
  const later = (days: number) =>
    new Date(new Date(today + "T12:00:00Z").getTime() + days * 86400000)
      .toISOString()
      .slice(0, 10);
  const rpc = async (name: string, data: unknown) => {
    const r = await page.request.post(
      process.env.SALARY_API_BASE + "/rpc/" + name,
      { headers: { Authorization: "Bearer " + token }, data },
    );
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  const salary = async (action: string, data: unknown) =>
    rpc("salary_command", {
      p_key: crypto.randomUUID(),
      p_action: action,
      p_data: data,
    });
  const tid = await rpc("post_transaction", {
    p_key: crypto.randomUUID(),
    p_kind: "opening",
    p_amount: 10000000,
    p_account_name: "حساب اختبار البطاقات",
    p_account_kind: "bank",
  });
  const ar = await page.request.get(
    process.env.SALARY_API_BASE + "/transactions?id=eq." + tid,
    { headers: { Authorization: "Bearer " + token } },
  );
  expect((await ar.json())[0].destination_id).toBeTruthy();
  const card = (
    await salary("credit_configure", {
      name: "بطاقة موثوقة",
      limit_minor: 1000000,
      available_minor: 1000000,
      statement_day: 20,
      due_day: 10,
      due_offset: 1,
      opening_due: later(10),
    })
  ).id;
  let loseNext = false;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("https://fixture.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/auth/"))
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          access_token: token,
          refresh_token: "local-only",
          expires_in: 3600,
          token_type: "bearer",
          user: {
            id: uid,
            email: "credit@example.test",
            app_metadata: {},
            user_metadata: {},
            role: "authenticated",
            aud: "authenticated",
            created_at: new Date().toISOString(),
          },
        }),
      });
    const path = url.pathname.replace(/^\/rest\/v1/, "");
    const r = await route.fetch({
      url: process.env.SALARY_API_BASE + path + url.search,
    });
    if (loseNext && path === "/rpc/credit_workflow_command") {
      loseNext = false;
      return route.abort("failed");
    }
    return route.fulfill({ response: r });
  });
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("credit@example.test");
  await page.getByLabel("كلمة المرور").fill("test-only");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  await page.getByRole("button", { name: /عرض سجل العمليات/ }).click();
  const overview = page.getByRole("region", { name: "ملخص البطاقة" });
  const dialog = () => page.getByRole("dialog");
  const row = (title: string, kind = "purchase") =>
    page
      .locator(`.event-line[data-event-kind="${kind}"]:not(.cancelled)`)
      .filter({ has: page.getByText(title, { exact: true }) })
      .first();
  const save = async () => {
    await dialog()
      .getByRole("button", { name: "حفظ ومزامنة", exact: true })
      .click();
    await expect(dialog()).not.toBeVisible();
  };
  const add = async (type = "credit_purchase") => {
    await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
    await dialog().getByLabel("ماذا تريد أن تضيف؟").selectOption(type);
  };
  const details = () => rpc("credit_card_details", { p_card_id: card });
  await expect(overview).toContainText("لم يُسجّل كشف بنك");
  await add();
  await expect(dialog().getByLabel("تاريخ أول قسط")).toHaveCount(0);
  await expect(dialog().getByLabel("عدد الأقساط المستقبلية")).toHaveCount(0);
  await dialog()
    .getByLabel("اسم المشتريات / الخدمة", { exact: true })
    .fill("شراء بسيط");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("300");
  await revealControl(
    dialog().getByLabel("ملاحظات (اختياري)", { exact: true }),
  );
  await dialog()
    .getByLabel("ملاحظات (اختياري)", { exact: true })
    .fill("ملاحظة شراء");
  await save();
  await row("شراء بسيط")
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  await dialog()
    .getByLabel("اسم المشتريات / الخدمة", { exact: true })
    .fill("شراء معدل");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("350");
  await save();
  expect((await details()).profile.balance_minor).toBe("-35000");
  await row("شراء معدل")
    .getByRole("button", { name: "إلغاء / عكس العملية", exact: true })
    .click();
  await expect(
    dialog().getByRole("textbox", { name: "المبلغ · ج.م" }),
  ).toHaveCount(0);
  await dialog().getByLabel("أؤكد عكس هذه العملية").check();
  await dialog()
    .getByRole("button", { name: "تأكيد العكس", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  expect((await details()).profile.balance_minor).toBe("0");
  await add();
  await dialog()
    .getByLabel("اسم المشتريات / الخدمة", { exact: true })
    .fill("شراء كشف");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("300");
  await save();
  await revealControl(
    page.getByRole("button", {
      includeHidden: true,
      name: "تسجيل كشف البنك",
      exact: true,
    }),
  );
  await page
    .getByRole("button", { name: "تسجيل كشف البنك", exact: true })
    .click();
  await dialog().getByLabel("بداية فترة الكشف").fill(later(-30));
  await dialog().getByLabel("نهاية فترة الكشف").fill(today);
  await dialog()
    .getByLabel("تاريخ استحقاق الكشف", { exact: true })
    .fill(later(20));
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("300");
  await dialog().getByLabel("الحد الأدنى من كشف البنك (اختياري)").fill("30");
  await save();
  await row("شراء كشف")
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  await dialog()
    .getByLabel("اسم المشتريات / الخدمة", { exact: true })
    .fill("شراء كشف مصحح");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("350");
  await save();
  expect((await details()).statement.closing_minor).toBe("30000");
  expect((await details()).profile.balance_minor).toBe("-35000");
  await row("شراء كشف مصحح")
    .getByRole("button", { name: "استرداد", exact: true })
    .click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("100");
  await save();
  expect((await details()).profile.balance_minor).toBe("-25000");
  await revealControl(
    page.getByRole("button", {
      includeHidden: true,
      name: "سداد عام للبطاقة · توزيع تلقائي على الأقدم",
      exact: true,
    }),
  );
  await page
    .getByRole("button", {
      name: "سداد عام للبطاقة · توزيع تلقائي على الأقدم",
      exact: true,
    })
    .click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("50");
  await expect(
    dialog().getByLabel("الحساب النقدي / البنكي", { exact: true }),
  ).toHaveCount(0);
  await dialog()
    .getByLabel("طريقة الدفع", { exact: true })
    .selectOption("debit");
  await save();
  expect((await details()).profile.balance_minor).toBe("-20000");
  await revealControl(
    page.getByRole("button", {
      includeHidden: true,
      name: "سداد عام للبطاقة · توزيع تلقائي على الأقدم",
      exact: true,
    }),
  );
  await page
    .getByRole("button", {
      name: "سداد عام للبطاقة · توزيع تلقائي على الأقدم",
      exact: true,
    })
    .click();
  await expect(
    dialog().getByLabel("المبلغ · ج.م", { exact: true }),
  ).toHaveValue("200.00");
  await expect(
    dialog().getByLabel("الحساب النقدي / البنكي", { exact: true }),
  ).toHaveCount(0);
  await dialog()
    .getByLabel("طريقة الدفع", { exact: true })
    .selectOption("debit");
  await save();
  expect((await details()).profile.balance_minor).toBe("0");
  await add("credit_installment");
  await dialog()
    .getByLabel("اسم المشتريات / الخدمة", { exact: true })
    .fill("خطة أقساط");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("1200");
  await dialog().getByLabel("عدد الأقساط المستقبلية").fill("3");
  await dialog().getByLabel("تاريخ أول قسط").fill(later(1));
  await save();
  await row("خطة أقساط", "installment")
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("1260");
  await save();
  expect((await details()).profile.balance_minor).toBe("-126000");
  await row("خطة أقساط", "installment")
    .getByRole("button", {
      name: "تعديل جدول الأقساط غير المدفوعة",
      exact: true,
    })
    .click();
  await expect(
    dialog().getByLabel("المبلغ · ج.م", { exact: true }),
  ).toHaveAttribute("readonly", "");
  await dialog().getByLabel("عدد الأقساط المستقبلية").fill("4");
  await dialog().getByLabel("تاريخ أول قسط").fill(later(2));
  await save();
  expect(
    (await details()).events
      .find(
        (e: { kind: string; title: string }) =>
          e.kind === "installment" && e.title === "خطة أقساط",
      )
      .dues.filter(
        (d: { remaining_minor: string }) => BigInt(d.remaining_minor) > 0n,
      ),
  ).toHaveLength(4);

  await row("خطة أقساط", "installment")
    .getByRole("button", { name: "عرض التفاصيل", exact: true })
    .click();
  await expect(dialog()).toContainText("الأقساط المتبقية");
  await page
    .getByRole("button", { name: "إغلاق الإضافة", exact: true })
    .click();
  await row("خطة أقساط", "installment")
    .getByRole("button", { name: "إنهاء خطة الأقساط", exact: true })
    .click();
  await dialog()
    .getByLabel("أؤكد أن البنك أو التاجر وافق على الإلغاء / الاسترداد")
    .check();
  await dialog()
    .getByRole("button", { name: "تأكيد الاسترداد", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  expect((await details()).profile.balance_minor).toBe("0");
  await add();
  await dialog()
    .getByLabel("اسم المشتريات / الخدمة", { exact: true })
    .fill("اختبار تكرار السداد");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("200");
  await save();
  await revealControl(
    page.getByRole("button", {
      includeHidden: true,
      name: "سداد عام للبطاقة · توزيع تلقائي على الأقدم",
      exact: true,
    }),
  );
  await page
    .getByRole("button", {
      name: "سداد عام للبطاقة · توزيع تلقائي على الأقدم",
      exact: true,
    })
    .click();
  await expect(
    dialog().getByLabel("الحساب النقدي / البنكي", { exact: true }),
  ).toHaveCount(0);
  await dialog()
    .getByLabel("طريقة الدفع", { exact: true })
    .selectOption("debit");
  await dialog()
    .getByRole("button", { name: "حفظ ومزامنة", exact: true })
    .click();
  await expect(dialog().getByLabel("أؤكد إضافة بند مشابه")).toBeVisible();
  await dialog().getByLabel("أؤكد إضافة بند مشابه").check();
  loseNext = true;
  await dialog()
    .getByRole("button", { name: "حفظ ومزامنة", exact: true })
    .click();
  await expect(dialog().getByRole("alert")).toBeVisible();
  await save();
  const current = await details();
  expect(current.profile.balance_minor).toBe("0");
  expect(
    current.events.filter(
      (e: { kind: string; cancelled: boolean }) =>
        e.kind === "repayment" && !e.cancelled,
    ),
  ).toHaveLength(3);
  await page.reload();
  await expect(overview).toBeVisible();
  expect((await details()).profile.balance_minor).toBe("0");
  await page.setViewportSize({ width: 320, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page
    .getByLabel("حجم النص", { exact: true })
    .selectOption("extra-large");
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Card overview" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});
