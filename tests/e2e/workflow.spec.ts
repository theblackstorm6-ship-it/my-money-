// Isolated HTTP contract fixture. Ledger correctness is tested against real PostgreSQL separately.
import { test, expect } from "@playwright/test";
test("sign in, create accounts, post income, expense and transfer, review balances", async ({
  page,
}) => {
  const accounts: {
      id: string;
      name: string;
      kind: string;
      balance_minor: string;
    }[] = [],
    transactions: Record<string, unknown>[] = [];
  const requests = new Map<string, string>();
  let rejectNext = false;
  const user = {
    id: "11111111-1111-4111-8111-111111111111",
    email: "owner@example.test",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: new Date().toISOString(),
  };
  await page.route("https://fixture.supabase.co/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    const reply = (body: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
        headers: { "access-control-allow-origin": "*" },
      });
    if (path === "/auth/v1/token")
      return reply({
        access_token: "test-token",
        refresh_token: "test-refresh",
        expires_in: 3600,
        token_type: "bearer",
        user,
      });
    if (path === "/auth/v1/logout") return reply({});
    if (path === "/rest/v1/rpc/finance_report")
      return reply({
        balance_as_of: "2026-01-01",
        cash_minor: "0",
        card_liability_minor: "0",
        debt_minor: "0",
        receivable_minor: "0",
        association_net_minor: "0",
        net_worth_minor: "0",
        reserved_minor: "0",
        safe_to_spend_minor: "0",
        due_principal_minor: "0",
        unreserved_requirements_minor: "0",
        actual_income_minor: "0",
        actual_expense_minor: "0",
        actual_surplus_minor: "0",
        expected_income_minor: "0",
        expected_expense_minor: "0",
        expected_surplus_minor: "0",
        forecast: [],
        daily: [],
        transactions: [],
        transaction_count: 0,
      });
    if (path === "/rest/v1/rpc/is_owner") return reply(true);
    if (path === "/rest/v1/account_balances") return reply(accounts);
    if (path === "/rest/v1/import_batches") return reply([]);
    if (
      [
        "/rest/v1/obligation_balances",
        "/rest/v1/schedule_balances",
        "/rest/v1/statement_balances",
      ].includes(path)
    )
      return reply([]);
    if (path === "/rest/v1/plan_balances") return reply([]);
    if (path === "/rest/v1/transactions")
      return reply([...transactions].reverse());
    if (path === "/rest/v1/rpc/post_transaction") {
      const p = route.request().postDataJSON();
      if (rejectNext) {
        rejectNext = false;
        return reply({ message: "temporary test failure" }, 503);
      }
      const existing = requests.get(p.p_key);
      if (existing) return reply(existing);
      const id = crypto.randomUUID();
      requests.set(p.p_key, id);
      let dest = p.p_destination;
      if (p.p_kind === "opening") {
        dest = crypto.randomUUID();
        accounts.push({
          id: dest,
          name: p.p_account_name,
          kind: p.p_account_kind,
          balance_minor: String(p.p_amount),
        });
      } else {
        if (p.p_source) {
          const a = accounts.find((a) => a.id === p.p_source)!;
          a.balance_minor = String(
            BigInt(a.balance_minor) - BigInt(p.p_amount),
          );
        }
        if (dest) {
          const a = accounts.find((a) => a.id === dest)!;
          a.balance_minor = String(
            BigInt(a.balance_minor) + BigInt(p.p_amount),
          );
        }
      }
      transactions.push({
        id,
        kind: p.p_kind,
        amount_minor: p.p_amount,
        description: p.p_description,
        source_id: p.p_source,
        destination_id: dest,
        created_at: new Date().toISOString(),
      });
      return reply(id);
    }
    return reply({ message: "Unexpected fixture request" }, 400);
  });
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("owner@example.test");
  await page.getByLabel("كلمة المرور").fill("test-only-password");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await expect(page.getByRole("navigation")).toBeVisible();
  async function create(name: string, kind: string, amount: string) {
    await page
      .getByRole("button", { name: "＋ حساب جديد", exact: true })
      .click();
    await page.getByLabel("اسم الحساب").fill(name);
    await page.getByLabel("نوع الحساب").selectOption(kind);
    await page.getByLabel("الرصيد الافتتاحي").fill(amount);
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "آخر المعاملات" }),
    ).toBeVisible();
  }
  await create("نقدي للاختبار", "cash", "100");
  await create("بنك للاختبار", "bank", "0");
  async function post(kind: string, amount: string, description: string) {
    await page
      .getByRole("button", { name: "＋ تسجيل معاملة", exact: true })
      .click();
    await page.getByLabel("نوع المعاملة").selectOption(kind);
    if (kind === "transfer")
      await page.getByLabel("إلى حساب").selectOption(accounts[1].id);
    await page.getByLabel("المبلغ").fill(amount);
    await page.getByLabel("وصف اختياري").fill(description);
    await page.getByRole("button", { name: "حفظ", exact: true }).click();
  }
  await post("income", "25", "دخل اختبار");
  await expect(page.getByText("دخل اختبار", { exact: true })).toBeVisible();
  await post("expense", "12", "مصروف اختبار");
  await expect(page.getByText("مصروف اختبار", { exact: true })).toBeVisible();
  rejectNext = true;
  await post("transfer", "30", "تحويل اختبار");
  await expect(page.getByRole("alert")).toContainText("لم يتأكد الحفظ");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(page.getByText("تحويل اختبار", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "الحسابات", exact: true }).click();
  await expect(page.locator(".account").first()).toContainText("٨٣٫٠٠");
  await expect(page.locator(".account").nth(1)).toContainText("٣٠٫٠٠");
  await page.getByRole("button", { name: "الإعدادات" }).click();
  await page.getByLabel("المظهر").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "المخطط", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "المخطط الشهري والميزانيات" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "التقارير", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "التقارير والتوقعات" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "الإعدادات" }).click();
  await page.getByRole("button", { name: "تسجيل الخروج", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "تسجيل الدخول", exact: true }),
  ).toBeVisible();
});
