import { revealControl } from "./disclosure-helpers";
// Real disposable PostgreSQL/PostgREST; no hosted credentials or financial data.
import { test, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
import { cairoDate } from "../../src/lib/financial/dates";
import { resolveNote } from "../../src/lib/financial/notes";
const uid = "33333333-3333-4333-8333-333333333333";
const encode = (v: unknown) =>
  Buffer.from(JSON.stringify(v)).toString("base64url");
const h = encode({ alg: "HS256", typ: "JWT" }),
  p = encode({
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
test("existing series: month, forward and whole edits preserve paid/history, future overrides, notes and reload identity", async ({
  page,
}) => {
  const mo = cairoDate().slice(0, 7) + "-01";
  const plus = (n: number) =>
    new Date(
      Date.UTC(Number(mo.slice(0, 4)), Number(mo.slice(5, 7)) - 1 + n, 1),
    )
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
  const command = (action: string, data: unknown) =>
    rpc("salary_command", {
      p_key: crypto.randomUUID(),
      p_action: action,
      p_data: data,
    });
  const snap = (month: string) => rpc("salary_snapshot", { p_month: month });
  const sid = (
    await command("item_create", {
      month: plus(-1),
      title: "مصروف البيت",
      kind: "obligation",
      amount_minor: 10000,
      recurring: true,
      method: "cash",
      payment_channel: "cash",
      due_day: 28,
      emoji: "home",
      notes: "Original recurring note",
    })
  ).series_id;
  await command("item_edit", {
    series_id: sid,
    month: plus(2),
    scope: "month",
    amount_minor: 35000,
  });
  await command("item_edit", {
    series_id: sid,
    month: plus(3),
    scope: "month",
    emoji: "i010",
  });
  await command("notes_set", {
    entity: "salary_rule",
    target_id: sid,
    month: plus(3),
    scope: "month",
    notes: "Future custom note",
  });
  await command("pay", {
    planner: true,
    series_id: sid,
    month: plus(1),
    amount_minor: 1000,
    payment_channel: "cash",
    date: cairoDate(),
  });
  const historic = (await snap(plus(-1))).items[0];
  const paid = (await snap(plus(1))).items[0];
  await page.route("https://fixture.supabase.co/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/auth/"))
      return route.fulfill({
        json: {
          access_token: token,
          refresh_token: "local-only",
          expires_in: 3600,
          token_type: "bearer",
          user: {
            id: uid,
            email: "recurring@example.test",
            app_metadata: {},
            user_metadata: {},
            role: "authenticated",
            aud: "authenticated",
            created_at: new Date().toISOString(),
          },
        },
      });
    const response = await route.fetch({
      url:
        process.env.SALARY_API_BASE +
        url.pathname.replace(/^\/rest\/v1/, "") +
        url.search,
    });
    return route.fulfill({ response });
  });
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("recurring@example.test");
  await page.getByLabel("كلمة المرور").fill("test-only");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  const dialog = () => page.getByRole("dialog");
  const open = async (month: string, title = "مصروف البيت") => {
    await page.getByLabel("شهر الخطة").fill(month.slice(0, 7));
    await page.getByRole("button", { name: "الميزانية", exact: true }).click();
    await page
      .locator(".budget-tile")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
      .getByRole("button", { name: "تعديل", exact: true })
      .click();
  };
  const confirm = async () => {
    await dialog()
      .getByRole("button", { name: "معاينة التعديل قبل الحفظ", exact: true })
      .click();
    await expect(
      dialog().getByRole("region", { name: "معاينة تأثير التعديل" }),
    ).toBeVisible();
    await dialog()
      .getByRole("button", {
        name: "تأكيد حفظ التعديل بهذا النطاق",
        exact: true,
      })
      .click();
    await expect(dialog()).not.toBeVisible();
  };
  await open(mo);
  await expect(
    dialog().getByRole("radio", {
      name: "الشهر ده والشهور الجاية",
      exact: true,
    }),
  ).toBeChecked();
  await dialog()
    .getByRole("radio", { name: "الشهر ده بس", exact: true })
    .check();
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("200");
  await confirm();
  expect((await snap(mo)).items[0].planned_minor).toBe("20000");
  expect((await snap(plus(4))).items[0].planned_minor).toBe("10000");
  await open(plus(2));
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("400");
  await confirm();
  expect((await snap(mo)).items[0].planned_minor).toBe("20000");
  expect((await snap(plus(4))).items[0].planned_minor).toBe("40000");
  const custom = await snap(plus(3));
  expect(custom.items[0].emoji).toBe("i010");
  expect(
    resolveNote(custom.notes, { entity: "salary_rule", id: sid }, plus(3)),
  ).toBe("Future custom note");
  await open(plus(4));
  await dialog()
    .getByRole("radio", {
      name: "كل الشهور المتاحة للتعديل",
      exact: true,
    })
    .check();
  await dialog()
    .getByLabel("اسم البند", { exact: true })
    .fill("مصروف البيت الجديد");
  await dialog().getByLabel("المبلغ · ج.م", { exact: true }).fill("500");
  await dialog()
    .getByLabel("طريقة الدفع", { exact: true })
    .selectOption("debit");
  await revealControl(dialog().getByLabel("تصنيف البند المالي"));
  await dialog().getByLabel("تصنيف البند المالي").selectOption("home");
  await revealControl(
    dialog().getByLabel("ملاحظات (اختياري)", { exact: true }),
  );
  await dialog()
    .getByLabel("ملاحظات (اختياري)", { exact: true })
    .fill("New unpaid notes");
  await confirm();
  const current = await snap(mo);
  expect(current.items[0].planned_minor).toBe("50000");
  expect(current.allocation.debit_planned_minor).toBe("50000");
  const paidAfter = await snap(plus(1));
  expect(paidAfter.items[0].planned_minor).toBe(paid.planned_minor);
  expect(paidAfter.items[0].title).toBe(paid.title);
  expect(
    resolveNote(paidAfter.notes, { entity: "salary_rule", id: sid }, plus(1)),
  ).toBe("Original recurring note");
  const old = (await snap(plus(-1))).items[0];
  expect(old.title).toBe(historic.title);
  expect(old.planned_minor).toBe(historic.planned_minor);
  await page.reload();
  await page.getByLabel("شهر الخطة").fill(plus(4).slice(0, 7));
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "مصروف البيت الجديد", exact: true }),
  ).toHaveCount(1);
  const fresh = await snap(plus(24));
  expect(fresh.items).toHaveLength(1);
  expect(fresh.items[0].series_id).toBe(sid);
  expect(fresh.items[0].category).toBe("home");
  expect(fresh.items[0].planned_minor).toBe("50000");
});
