// Real database + PostgREST. Only Supabase's login HTTP response uses a synthetic local identity.
import { test, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
const uid = "55555555-5555-4555-8555-555555555555";
const enc = (x: unknown) =>
  Buffer.from(JSON.stringify(x)).toString("base64url");
const unsigned =
  enc({ alg: "HS256", typ: "JWT" }) +
  "." +
  enc({
    role: "authenticated",
    sub: uid,
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
const token =
  unsigned +
  "." +
  createHmac("sha256", "salary-live-test-only-secret-0000000000000000")
    .update(unsigned)
    .digest("base64url");
type Item = {
  title: string;
  amount_minor: string;
  planned_minor: string;
  paid_minor: string;
  remaining_minor: string;
  cancelled: boolean;
};
test("an income item is received, corrected, undone, edited, removed and restored from its own card", async ({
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
    return route.fulfill({
      response: await route.fetch({
        url: process.env.SALARY_API_BASE + path + u.search,
      }),
    });
  });
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("local@example.test");
  await page.getByLabel("كلمة المرور").fill("synthetic-login");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await expect(page.getByText("المتبقي", { exact: true })).toBeVisible();
  const month = await page.getByLabel("شهر الخطة").inputValue();
  const [y, m] = month.split("-").map(Number);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  const snapshot = async (of = month) => {
    const r = await page.request.post(
      process.env.SALARY_API_BASE + "/rpc/salary_snapshot",
      {
        headers: { Authorization: "Bearer " + token },
        data: { p_month: of + "-01" },
      },
    );
    expect(r.ok(), await r.text()).toBe(true);
    return r.json();
  };
  const income = async (of = month) => {
    const s = await snapshot(of);
    const i = (s.items as Item[]).find((x) => x.title.startsWith("علاء"));
    return {
      effective: s.effective_income_minor,
      planned: i?.planned_minor,
      paid: i?.paid_minor,
      remaining: i?.remaining_minor,
      cancelled: i?.cancelled,
    };
  };
  const dialog = page.getByRole("dialog");
  const card = page.getByRole("article", { name: /^علاء/ });
  const press = (name: string) =>
    card.getByRole("button", { name, exact: true }).click();
  const pressFirst = (name: string) =>
    card.getByRole("button", { name, exact: true }).first().click();
  const confirm = async (name: string) => {
    await dialog.getByRole("button", { name, exact: true }).click();
    await expect(dialog).toHaveCount(0);
  };
  const shot = async (name: string) => {
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
  };

  await page.getByRole("button", { name: "تعديل", exact: true }).first().click();
  await page.getByRole("button", { name: "＋ دخل", exact: true }).click();
  await dialog.getByLabel("الاسم", { exact: true }).fill("علاء");
  await dialog.getByLabel(/^المبلغ/).fill("4500");
  await dialog.getByLabel("يتكرر كل شهر").check();
  await shot("add");
  await confirm("حفظ");
  await expect(card).toContainText("لسه ما استلمتوش");
  await shot("waiting");
  expect(await income()).toEqual({
    effective: "450000",
    planned: "450000",
    paid: "0",
    remaining: "450000",
    cancelled: false,
  });

  // Part of the income arrives: the rest stays visible and expected.
  await press("استلمت");
  await dialog.getByLabel(/^المبلغ اللي استلمته/).fill("3000");
  await expect(dialog).toContainText("لسه جاي؟");
  await shot("receive");
  await confirm("استلمت");
  await expect(card).toContainText("استلمت جزء");
  await shot("partial");
  expect(await income()).toMatchObject({
    effective: "450000",
    planned: "450000",
    paid: "300000",
    remaining: "150000",
  });
  // The rest is not coming after all, then it is again (also how an older receipt is fixed).
  await press("تغيير المبلغ");
  await dialog.getByLabel("لأ، مش جاي").check();
  await confirm("حفظ");
  await expect(card).toContainText("مش محسوب في الشهر");
  expect(await income()).toMatchObject({
    effective: "300000",
    remaining: "0",
  });
  await shot("received");
  await press("تغيير المبلغ");
  await confirm("حفظ");
  await expect(card).toContainText("استلمت جزء");
  expect(await income()).toMatchObject({
    effective: "450000",
    remaining: "150000",
  });
  await press("استلمت الباقي");
  await confirm("استلمت");
  await expect(card.getByText("استلمته", { exact: true })).toBeVisible();
  expect(await income()).toMatchObject({
    effective: "450000",
    paid: "450000",
    remaining: "0",
  });
  // Undo both receipts: the full estimate is expected again.
  await pressFirst("إلغاء الاستلام");
  await expect(card).toContainText("استلمت جزء");
  await pressFirst("إلغاء الاستلام");
  await expect(card).toContainText("لسه ما استلمتوش");
  expect(await income()).toMatchObject({
    effective: "450000",
    paid: "0",
    remaining: "450000",
  });

  // One month, then every month from here.
  await press("تعديل");
  await dialog.getByLabel(/^المبلغ/).fill("5000");
  await shot("edit");
  await confirm("حفظ");
  await expect.poll(income).toMatchObject({ planned: "500000" });
  expect(await income(next)).toMatchObject({ planned: "450000" });
  await press("تعديل");
  await dialog.getByLabel(/^المبلغ/).fill("6000");
  await dialog.getByLabel(/وكل اللي بعده$/).check();
  await confirm("حفظ");
  await expect.poll(income).toMatchObject({ planned: "600000" });
  expect(await income(next)).toMatchObject({ planned: "600000" });

  // Removing a received month reverses its receipt, and only that month changes.
  await press("استلمت");
  await confirm("استلمت");
  await expect.poll(income).toMatchObject({ paid: "600000" });
  await press("حذف");
  await expect(dialog).toContainText("الحذف هيلغي الاستلام كمان");
  await shot("remove");
  await confirm("حذف");
  await expect(card).toHaveCount(0);
  expect(await income()).toMatchObject({
    effective: "0",
    paid: "0",
    cancelled: true,
  });
  expect(await income(next)).toMatchObject({ effective: "600000" });
  await page.getByText("المحذوف (١)", { exact: true }).click();
  await shot("removed");
  await page.getByRole("button", { name: "رجّعه", exact: true }).click();
  await expect(card).toBeVisible();
  expect(await income()).toMatchObject({ effective: "600000" });

  // Stopping from this month removes the following ones, including one restored by itself.
  await page.getByLabel("شهر الخطة").fill(next);
  await press("حذف");
  await confirm("حذف");
  await page.getByText("المحذوف (١)", { exact: true }).click();
  await page.getByRole("button", { name: "رجّعه", exact: true }).click();
  await expect(card).toBeVisible();
  await page.getByLabel("شهر الخطة").fill(month);
  await expect(card).toBeVisible();
  await press("حذف");
  await dialog.getByLabel(/وكل اللي بعده$/).check();
  await confirm("حذف");
  await expect(card).toHaveCount(0);
  expect(await income(next)).toMatchObject({ effective: "0" });
  await page.getByText("المحذوف (١)", { exact: true }).click();
  await page.getByRole("button", { name: "رجّعه كل شهر", exact: true }).click();
  await expect(card).toBeVisible();
  expect(await income()).toMatchObject({ effective: "600000" });
  const after = new Date(Date.UTC(y, m + 1, 1)).toISOString().slice(0, 7);
  expect(await income(after)).toMatchObject({ effective: "600000" });

  // Whatever was undone leaves balanced books: no received money remains.
  expect(
    (await snapshot()).payments.filter((p: { reversed: boolean }) => !p.reversed),
  ).toEqual([]);
  expect(errors).toEqual([]);
});
