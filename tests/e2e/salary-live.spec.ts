import { revealControl } from "./disclosure-helpers";
import { iconId } from "../../src/lib/financial/icons";
// Real database + PostgREST. Only Supabase's login HTTP response uses a synthetic local identity.
import { test, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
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
test("account-free Cash/Debit salary plan, recurring edits and payments persist in Arabic/English", async ({
  page,
}) => {
  const errors: string[] = [];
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
    return route.fulfill({ response: r });
  });
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("local@example.test");
  await page.getByLabel("كلمة المرور").fill("synthetic-login");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await expect(page.getByText("المتبقي", { exact: true })).toBeVisible();
  const month = await page.getByLabel("شهر الخطة").inputValue();
  expect(month).toMatch(/^\d{4}-\d{2}$/);
  const dialog = () => page.getByRole("dialog");
  async function add(type: string) {
    await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
    await dialog().getByLabel("ماذا تريد أن تضيف؟").selectOption(type);
  }
  async function save() {
    const preview = dialog().getByRole("button", {
      name: "معاينة التعديل قبل الحفظ",
      exact: true,
    });
    if (await preview.count()) {
      await preview.click();
      await expect(
        dialog().getByRole("region", { name: "معاينة تأثير التعديل" }),
      ).toBeVisible();
      await dialog()
        .getByRole("button", {
          name: "تأكيد حفظ التعديل بهذا النطاق",
          exact: true,
        })
        .click();
    } else
      await dialog()
        .getByRole("button", { name: "حفظ ومزامنة", exact: true })
        .click();
    await expect(dialog()).not.toBeVisible();
  }

  const rpc = async (name: string, data: unknown) => {
    const r = await page.request.post(
      process.env.SALARY_API_BASE + "/rpc/" + name,
      { headers: { Authorization: "Bearer " + token }, data },
    );
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  const snapshot = () => rpc("salary_snapshot", { p_month: month + "-01" });
  await expect(dialog()).toHaveCount(0);
  await revealControl(
    page.getByRole("button", {
      includeHidden: true,
      name: "ضبط الراتب",
      exact: true,
    }),
  );
  await page.getByRole("button", { name: "ضبط الراتب", exact: true }).click();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("10000");
  await save();
  for (const method of ["cash", "debit"]) {
    await add("obligation");
    await expect(dialog().getByLabel("اسم البند")).toHaveAttribute(
      "autocomplete",
      "off",
    );
    await dialog()
      .getByLabel("اسم البند")
      .fill("Plan " + method);
    await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("500");
    await dialog()
      .getByLabel("طريقة الدفع", { exact: true })
      .selectOption(method);
    await dialog()
      .getByLabel("تاريخ الاستحقاق", { exact: true })
      .fill(month + "-28");
    await expect(
      dialog().locator(".calendar-field .muted").first(),
    ).not.toBeEmpty();
    await revealControl(dialog().getByLabel("يتكرر كل شهر"));
    await dialog().getByLabel("يتكرر كل شهر").check();
    await revealControl(dialog().getByLabel("ابحث عن أيقونة"));
    await dialog().getByLabel("ابحث عن أيقونة").fill("wifi");
    await dialog().getByRole("button", { name: "إنترنت", exact: true }).click();
    await revealControl(
      dialog().getByLabel("ملاحظات (اختياري)", { exact: true }),
    );
    await dialog()
      .getByLabel("ملاحظات (اختياري)", { exact: true })
      .fill("Planner note " + method);
    await save();
  }
  expect((await snapshot()).remaining_minor).toBe("900000");
  expect(
    (await snapshot()).items
      .filter((i: { kind: string }) => i.kind !== "income")
      .every((i: { emoji: string }) => i.emoji === iconId("wifi")),
  ).toBe(true);
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  const tile = (name: string) =>
    page.locator(".budget-tile").filter({
      has: page.getByRole("heading", {
        name,
        exact: true,
        includeHidden: true,
      }),
    });
  await tile("Plan debit")
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  await revealControl(dialog().getByLabel("ابحث عن أيقونة"));
  await expect(
    dialog().getByRole("button", { name: "إنترنت", exact: true }).first(),
  ).toHaveAttribute("aria-pressed", "true");
  await revealControl(dialog().getByLabel("ابحث عن أيقونة"));
  await dialog().getByLabel("ابحث عن أيقونة").fill("car");
  await dialog().getByRole("button", { name: "سيارة", exact: true }).click();
  await dialog()
    .getByRole("radio", { name: "الشهر ده بس", exact: true })
    .check();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("600");
  await save();
  expect((await snapshot()).remaining_minor).toBe("890000");
  expect(
    (await snapshot()).items.find(
      (i: { title: string }) => i.title === "Plan debit",
    ).emoji,
  ).toBe(iconId("car"));
  const futureMonth = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1),
  )
    .toISOString()
    .slice(0, 10);
  const future = await rpc("salary_snapshot", { p_month: futureMonth });
  expect(
    future.items.find((i: { title: string }) => i.title === "Plan debit").emoji,
  ).toBe(iconId("wifi"));

  for (const method of ["cash", "debit"]) {
    await tile("Plan " + method)
      .getByRole("button", { name: "تسجيل الدفع", exact: true })
      .click();
    await expect(
      dialog().getByLabel("الحساب النقدي / البنكي", { exact: true }),
    ).toHaveCount(0);
    await dialog()
      .getByLabel("طريقة الدفع", { exact: true })
      .selectOption(method);
    await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("100");
    await dialog()
      .getByRole("button", { name: "تأكيد الدفع / الاستلام", exact: true })
      .click();
    await expect(dialog()).not.toBeVisible();
  }
  const after = await snapshot();
  expect(after.remaining_minor).toBe("890000");
  expect(after.allocation.cash_paid_minor).toBe("10000");
  expect(after.allocation.debit_paid_minor).toBe("10000");
  await page.reload();
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  await expect(tile("Plan debit")).toContainText("Planner note debit");
  await rpc("obligation_command", {
    p_key: crypto.randomUUID(),
    p_action: "create",
    p_data: {
      kind: "debt",
      title: "Legacy planner repayment",
      amount_minor: 9000,
      periods: 3,
      start_date: month + "-12",
      existing: true,
    },
  });
  await page.reload();
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  const legacyPay = tile("Legacy planner repayment").getByRole("button", {
    name: "تسجيل سداد",
    exact: true,
    includeHidden: true,
  });
  await revealControl(legacyPay);
  await legacyPay.click();
  await expect(
    dialog().getByLabel("الحساب النقدي / البنكي", { exact: true }),
  ).toHaveCount(0);
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("10");
  await save();
  const exported = await rpc("export_finance", {});
  expect(
    exported.tables.obligation_payments.some(
      (p: { payment_date: string; amount_minor: number }) =>
        p.payment_date && Number(p.amount_minor) === 1000,
    ),
  ).toBe(true);

  await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
  const choices = await dialog()
    .getByLabel("ماذا تريد أن تضيف؟")
    .locator("option")
    .evaluateAll((opts) => opts.map((o) => (o as HTMLOptionElement).value));
  expect(choices).not.toContain("account");
  expect(choices).not.toContain("withdrawal");
  await dialog()
    .getByRole("button", { name: "إغلاق الإضافة", exact: true })
    .click();
  await page.setViewportSize({ width: 320, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  // Complete one recurring occurrence, then reverse only its final payment.
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  const unpaidBefore = (await snapshot()).items.find(
    (i: { title: string }) => i.title === "Plan debit",
  );
  await tile("Plan debit")
    .getByRole("button", { name: "تسجيل الدفع", exact: true })
    .click();
  await dialog()
    .getByRole("button", { name: "تأكيد الدفع / الاستلام", exact: true })
    .click();
  await expect(dialog()).not.toBeVisible();
  await expect(tile("Plan debit")).not.toBeVisible();
  const completedSection = page.locator(".completed-payments");
  await expect(completedSection).not.toHaveAttribute("open");
  await completedSection.locator(":scope > summary").click();
  await expect(tile("Plan debit")).toBeVisible();
  const nextData = await rpc("salary_snapshot", {
    p_month: futureMonth,
  });
  expect(
    nextData.items.find((i: { title: string }) => i.title === "Plan debit")
      .remaining_minor,
  ).not.toBe("0");
  await page
    .getByRole("button", { name: "سجل مدفوعات الشهر", exact: true })
    .click();
  const paymentRows = page
    .locator(".paid-line")
    .filter({ hasText: "Plan debit" });
  const finalRow = paymentRows.filter({
    // money() drops ".00" for whole pounds and keeps two digits otherwise.
    hasText: new Intl.NumberFormat("ar-EG", {
      minimumFractionDigits:
        Number(unpaidBefore.remaining_minor) % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(Number(unpaidBefore.remaining_minor) / 100),
  });
  const reverseButton = finalRow.getByRole("button", {
    name: "عكس الدفع",
    exact: true,
    includeHidden: true,
  });
  await revealControl(reverseButton);
  await reverseButton.click();
  await page.getByRole("button", { name: /المطلوب دفعه/ }).click();
  await expect(
    page.locator(".unpaid-items").filter({ has: tile("Plan debit") }),
  ).toBeVisible();
  expect(
    (await snapshot()).items.find(
      (i: { title: string }) => i.title === "Plan debit",
    ).remaining_minor,
  ).toBe(unpaidBefore.remaining_minor);
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await page.getByRole("button", { name: "Smart Add", exact: true }).click();
  await dialog()
    .getByLabel("What would you like to add?")
    .selectOption("obligation");
  await expect(dialog().getByLabel("Due date", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
