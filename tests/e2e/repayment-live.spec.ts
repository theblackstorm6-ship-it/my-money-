import { revealControl } from "./disclosure-helpers";
import { test, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
import { cairoDate } from "../../src/lib/financial/dates";
const uid = "44444444-4444-4444-8444-444444444444";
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
test("per-purchase and installment repayments, bulk allocations, retry, reload, history and mobile layouts persist in PostgreSQL", async ({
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
  const card = (
    await salary("credit_configure", {
      name: "بطاقة التخصيص",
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
    if (loseNext && path === "/rpc/credit_repayment_command") {
      loseNext = false;
      return route.abort("failed");
    }
    return route.fulfill({ response: r });
  });
  const purchase = async (title: string, amount: number, periods = 1) =>
    (
      await rpc("credit_workflow_command", {
        p_key: crypto.randomUUID(),
        p_action: periods > 1 ? "installment" : "purchase",
        p_data: {
          card_id: card,
          title,
          amount_minor: amount,
          periods,
          date: today,
          first_due: today,
        },
      })
    ).id;
  await purchase("الشراء الأول", 10000);
  await purchase("الشراء الثاني", 20000);
  await purchase("تقسيط الهاتف", 12600, 3);
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("credit@example.test");
  await page.getByLabel("كلمة المرور").fill("test-only");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  const state = () => rpc("credit_repayment_state", { p_card_id: card });
  const dialog = () => page.getByRole("dialog");
  const due = (title: string, sequence = 1) =>
    page.locator(".purchase-due").filter({
      has: page.getByRole("heading", {
        name:
          sequence > 1
            ? `${title} · ${sequence}/3`
            : new RegExp(`^${title}( · 1/3)?$`),
        includeHidden: true,
      }),
    });
  const preview = () =>
    dialog()
      .getByRole("button", { name: "معاينة السداد", exact: true })
      .click();
  const previewEnglish = () =>
    dialog()
      .getByRole("button", { name: "Preview repayment", exact: true })
      .click();
  const confirm = () =>
    dialog()
      .getByRole("button", {
        name: "أؤكد أنني سددت هذا المبلغ بالفعل",
        exact: true,
      })
      .click();
  await expect(
    page.getByRole("button", { name: /عرض سجل العمليات/, includeHidden: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".event-line")).toHaveCount(0);
  await due("الشراء الثاني")
    .getByRole("button", { name: "سداد", exact: true })
    .click();
  await expect(dialog().getByLabel("مبلغ السداد", { exact: true })).toHaveValue(
    "200.00",
  );
  await expect(dialog().getByLabel("طريقة الدفع", { exact: true })).toHaveValue(
    "debit",
  );
  await dialog().getByLabel("مبلغ السداد", { exact: true }).fill("50");
  await revealControl(dialog().getByLabel("ملاحظات (اختياري)"));
  await dialog()
    .getByLabel("ملاحظات (اختياري)")
    .fill("سداد جزئي\nPurchase allocation");
  await preview();
  loseNext = true;
  await confirm();
  await expect(dialog().getByRole("alert")).toBeVisible();
  await confirm();
  await expect(dialog()).not.toBeVisible();
  let result = await state();
  expect(
    result.targets.find((d: { title: string }) => d.title === "الشراء الأول")
      .paid_minor,
  ).toBe("0");
  expect(
    result.targets.find((d: { title: string }) => d.title === "الشراء الثاني")
      .remaining_minor,
  ).toBe("15000");
  expect(
    result.events.filter((e: { kind: string }) => e.kind === "repayment"),
  ).toHaveLength(1);
  await page.reload();
  await expect(due("الشراء الثاني")).toContainText("مسدد جزئيًا");
  // Two purchases, one actual repayment. The first item's amount is not the card debt.
  await page
    .getByRole("button", { name: "سداد أكتر من بند", exact: true })
    .first()
    .click();
  await dialog()
    .getByRole("checkbox", { name: /الشراء الأول/ })
    .check();
  await dialog()
    .getByRole("checkbox", { name: /الشراء الثاني/ })
    .check();
  await expect(dialog().getByLabel("مبلغ السداد", { exact: true })).toHaveValue(
    "250.00",
  );
  await preview();
  await confirm();
  await expect(dialog()).not.toBeVisible();
  await expect(due("الشراء الأول")).not.toBeVisible();
  await expect(
    page.locator(".completed-payments").filter({ has: due("الشراء الأول") }),
  ).not.toHaveAttribute("open");
  await expect(due("الشراء الأول")).toContainText("مسدد");
  await expect(due("الشراء الثاني")).toContainText("مسدد");
  await due("تقسيط الهاتف")
    .getByRole("button", { name: "سداد", exact: true })
    .click();
  await expect(dialog().getByLabel("مبلغ السداد", { exact: true })).toHaveValue(
    "42.00",
  );
  await expect(
    dialog().getByRole("checkbox", { checked: true, includeHidden: true }),
  ).toHaveCount(1);
  await preview();
  await confirm();
  await expect(dialog()).not.toBeVisible();
  result = await state();
  expect(
    result.targets
      .filter(
        (d: { title: string; sequence: number }) =>
          d.title === "تقسيط الهاتف" && d.sequence > 1,
      )
      .every((d: { paid_minor: string }) => d.paid_minor === "0"),
  ).toBe(true);
  await expect(due("تقسيط الهاتف", 2)).toContainText("قادم · ليس مستحقًا الآن");
  // Explicit unallocated actual payment, then allocation without a second bank posting.
  await page
    .getByRole("button", { name: "سداد أكتر من بند", exact: true })
    .first()
    .click();
  await dialog().getByLabel("مبلغ السداد", { exact: true }).fill("10");
  await preview();
  await confirm();
  await expect(dialog()).not.toBeVisible();
  result = await state();
  expect(result.unallocated_minor).toBe("1000");
  const payment = result.unallocated_payments[0].id;
  await due("تقسيط الهاتف", 2)
    .getByRole("button", { name: "سداد", exact: true })
    .click();
  await revealControl(dialog().getByLabel("استخدام سداد مسجّل قبل كده"));
  await dialog().getByLabel("استخدام سداد مسجّل قبل كده").selectOption(payment);
  await dialog().getByLabel("مبلغ السداد للبند", { exact: true }).fill("5");
  await preview();
  await dialog()
    .getByRole("button", { name: "استخدام السداد المسجّل", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  result = await state();
  expect(
    result.events.filter((e: { kind: string }) => e.kind === "repayment"),
  ).toHaveLength(4);
  expect(result.unallocated_minor).toBe("500");
  await revealControl(
    page.getByRole("button", { name: /عرض سجل العمليات/, includeHidden: true }),
  );
  await page.getByRole("button", { name: /عرض سجل العمليات/ }).click();
  await page
    .getByLabel("نوع العملية", { exact: true })
    .selectOption("repayment");
  await expect(page.locator(".event-line")).toHaveCount(4);
  await expect(page.locator(".event-line").first()).toContainText(
    "وقت التسجيل · القاهرة",
  );
  await page
    .getByLabel("ترتيب السجل", { exact: true })
    .selectOption("effective");
  await expect(page.locator(".event-line")).toHaveCount(4);
  await page.getByRole("button", { name: /إخفاء السجل/ }).click();
  await expect(page.locator(".event-line")).toHaveCount(0);
  // A future installment switched the plan month; repayments belong to their
  // actual financial month, independently of the due month they funded.
  await page.getByLabel("شهر الخطة", { exact: true }).fill(today.slice(0, 7));
  // Recorded repayments are actionable without searching the operations log.
  const recorded = page.locator(
    `.recorded-repayments article[data-payment-id="${payment}"]`,
  );
  await revealControl(recorded);
  await expect(recorded).toBeVisible();
  const original = (await state()).events.find(
    (e: { id: string }) => e.id === payment,
  );
  await recorded
    .getByRole("button", { name: "تعديل السداد", exact: true })
    .click();
  await expect(
    dialog().getByLabel("المبلغ · ج.م", { exact: true }),
  ).toHaveAttribute("readonly", "");
  await expect(dialog()).toContainText("يمكن تعديل الاسم والملاحظات");
  await dialog().locator('input[name="title"]').fill("وصف السداد المصحح");
  await revealControl(dialog().getByLabel("ملاحظات (اختياري)"));
  await dialog().getByLabel("ملاحظات (اختياري)").fill("مراجعة سداد مسجل");
  await dialog()
    .getByRole("button", { name: "حفظ ومزامنة", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  expect(
    (await state()).events.find((e: { id: string }) => e.id === payment).title,
  ).toBe("وصف السداد المصحح");
  await recorded
    .getByRole("button", { name: "إلغاء السداد المسجّل", exact: true })
    .click();
  await expect(dialog()).toContainText("لا يلغي أي دفع لدى البنك");
  const beforeCancel = await rpc("salary_snapshot", {
    p_month: today.slice(0, 7) + "-01",
  });
  await dialog().getByLabel("راجعت السداد المختار وفاهم أثر إلغائه").check();
  await dialog()
    .getByRole("button", { name: "تأكيد العكس", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  result = await state();
  const cancelled = result.events.find((e: { id: string }) => e.id === payment);
  expect(cancelled.cancelled).toBe(true);
  expect(cancelled.created_at).toBe(original.created_at);
  expect(cancelled.event_date).toBe(original.event_date);
  expect(
    result.targets.find(
      (d: { title: string; sequence: number }) =>
        d.title === "تقسيط الهاتف" && d.sequence === 2,
    ).paid_minor,
  ).toBe("0");
  expect(
    (await rpc("salary_snapshot", { p_month: today.slice(0, 7) + "-01" }))
      .remaining_minor,
  ).toBe(beforeCancel.remaining_minor);
  await expect(recorded).toContainText("السداد ملغي");
  await expect(
    recorded.getByRole("button", { name: "إلغاء السداد المسجّل", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await page.getByLabel("شهر الخطة", { exact: true }).fill(today.slice(0, 7));
  await page.getByRole("button", { name: "البطاقات", exact: true }).click();
  await revealControl(recorded);
  await expect(
    page.locator(`.recorded-repayments article[data-payment-id="${payment}"]`),
  ).toContainText("السداد ملغي");
  // A fully settled installment returns immediately after its real repayment is reversed.
  const installmentPayment = (await state()).events.find(
    (e: { kind: string; amount_minor: number; cancelled: boolean }) =>
      e.kind === "repayment" && Number(e.amount_minor) === 4200 && !e.cancelled,
  );
  await expect(due("تقسيط الهاتف")).not.toBeVisible();
  await page
    .locator(
      `.recorded-repayments article[data-payment-id="${installmentPayment.id}"]`,
    )
    .getByRole("button", { name: "إلغاء السداد المسجّل", exact: true })
    .click();
  await dialog().getByLabel("راجعت السداد المختار وفاهم أثر إلغائه").check();
  await dialog()
    .getByRole("button", { name: "تأكيد العكس", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  await expect(due("تقسيط الهاتف")).toBeVisible();
  await expect(due("تقسيط الهاتف", 2)).toBeVisible();
  await expect(due("تقسيط الهاتف", 3)).toBeVisible();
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
    page.getByRole("heading", {
      name: "Purchases and installments",
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .locator(".purchase-due")
    .filter({
      has: page.getByRole("heading", {
        name: "تقسيط الهاتف · 2/3",
        exact: true,
      }),
    })
    .getByRole("button", { name: "Repay", exact: true })
    .click();
  await expect(
    dialog().getByLabel("Repayment amount", { exact: true }),
  ).toBeVisible();
  expect(
    await dialog().evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await previewEnglish();
  expect(
    await dialog().evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await page
    .getByRole("button", { name: "Close Smart Add", exact: true })
    .click();
  expect(errors).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
});
