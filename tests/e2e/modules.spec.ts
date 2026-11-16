// HTTP-contract UI tests only; real accounting/security/restore tests run in PostgreSQL.
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { verifyBackup } from "../../src/lib/financial/backup";
const uid = "11111111-1111-4111-8111-111111111111";
test("planner payments, obligation schedules, statements, reviewed import and backup controls", async ({
  page,
}, testInfo) => {
  const accounts = [
    { id: "cash", name: "نقدي اختبار", kind: "cash", balance_minor: "100000" },
    {
      id: "card",
      name: "بطاقة اختبار",
      kind: "credit_card",
      balance_minor: "-2000",
    },
  ];
  const plans: any[] = [],
    obligations: any[] = [],
    schedules: any[] = [],
    statements: any[] = [],
    batches: any[] = [],
    commands: any[] = [];
  const report = {
    balance_as_of: "2026-11-16",
    cash_minor: "100000",
    card_liability_minor: "2000",
    debt_minor: "0",
    receivable_minor: "0",
    association_net_minor: "0",
    net_worth_minor: "98000",
    reserved_minor: "0",
    safe_to_spend_minor: "98000",
    unreserved_requirements_minor: "0",
    due_principal_minor: "0",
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
  };
  await page.route("https://fixture.supabase.co/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const reply = (body: unknown) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/auth/v1/token")
      return reply({
        access_token: "fixture-token",
        refresh_token: "fixture-refresh",
        expires_in: 3600,
        token_type: "bearer",
        user: {
          id: uid,
          email: "test@example.test",
          app_metadata: {},
          user_metadata: {},
          aud: "authenticated",
          created_at: new Date().toISOString(),
        },
      });
    const resources: Record<string, unknown> = {
      account_balances: accounts,
      transactions: [],
      plan_balances: plans,
      obligation_balances: obligations,
      schedule_balances: schedules,
      statement_balances: statements,
      import_batches: batches,
    };
    if (!path.includes("/rpc/"))
      return reply(resources[path.split("/").pop()!] ?? []);
    const rpc = path.split("/").pop();
    if (rpc === "is_owner") return reply(true);
    if (rpc === "finance_report") return reply(report);
    if (rpc === "export_finance")
      return reply({
        schema_version: 5,
        user_id: uid,
        generated_at: new Date().toISOString(),
        tables: {
          accounts,
          transactions: [],
          ledger_entries: [],
          plan_items: plans,
        },
      });
    const p = route.request().postDataJSON();
    commands.push({ rpc, ...p });
    const d = p.p_data;
    if (rpc === "plan_command") {
      if (p.p_action === "create")
        plans.push({
          id: "plan1",
          ...d,
          closed: false,
          paid_minor: "0",
          reserved_minor: "0",
          remaining_minor: String(d.amount_minor),
        });
      if (p.p_action === "fund")
        plans[0].reserved_minor = String(d.amount_minor);
      if (p.p_action === "spend") {
        plans[0].paid_minor = String(d.amount_minor);
        plans[0].remaining_minor = String(
          plans[0].amount_minor - d.amount_minor,
        );
        plans[0].reserved_minor = String(
          Number(plans[0].reserved_minor) - d.amount_minor,
        );
      }
      return reply({ id: "plan1" });
    }
    if (rpc === "obligation_command") {
      if (p.p_action === "create") {
        obligations.push({
          id: "loan",
          title: d.title,
          kind: d.kind,
          outstanding_minor: String(d.amount_minor),
          balance_minor: String(-d.amount_minor),
        });
        schedules.push({
          id: "sched1",
          obligation_id: "loan",
          title: d.title,
          kind: d.kind,
          due_date: d.start_date,
          direction: "pay",
          amount_minor: d.amount_minor,
          paid_minor: "0",
          remaining_minor: String(d.amount_minor),
        });
      }
      if (p.p_action === "settle") {
        schedules[0].remaining_minor = String(
          schedules[0].amount_minor - d.amount_minor,
        );
        obligations[0].outstanding_minor = schedules[0].remaining_minor;
      }
      if (p.p_action === "statement")
        statements.push({
          id: "st1",
          account_id: d.card_id,
          start_date: d.start_date,
          end_date: d.end_date,
          due_date: d.due_date,
          closing_minor: "2000",
          remaining_minor: "2000",
        });
      if (p.p_action === "repay_card")
        accounts[1].balance_minor = String(
          Number(accounts[1].balance_minor) + d.amount_minor,
        );
      return reply({ id: "loan" });
    }
    if (rpc === "data_command") {
      if (p.p_action === "stage_import")
        batches.push({
          id: "batch",
          rows: d.rows,
          source_url: d.source_url,
          state: "reviewed",
          created_at: new Date().toISOString(),
        });
      if (p.p_action === "apply_import") batches[0].state = "applied";
      return reply({ id: "batch" });
    }
    return reply({});
  });
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("test@example.test");
  await page.getByLabel("كلمة المرور").fill("fixture-password");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await page.getByRole("button", { name: "المخطط", exact: true }).click();
  await page.getByLabel("العنوان", { exact: true }).fill("مظروف اختبار");
  await page.getByLabel("طريقة المتابعة").selectOption("funded");
  await page.getByLabel("المبلغ المخطط").fill("100");
  await page.getByRole("button", { name: "إضافة البند", exact: true }).click();
  const plan = page
    .locator(".plan-row")
    .filter({ has: page.getByRole("heading", { name: "مظروف اختبار" }) });
  await expect(plan).toBeVisible();
  await plan.getByLabel("العملية").selectOption("fund");
  await plan.getByLabel("المبلغ", { exact: true }).fill("80");
  await plan.getByRole("button", { name: "تأكيد العملية" }).click();
  await expect(plan).toContainText("٨٠٫٠٠");
  await plan.getByLabel("العملية").selectOption("spend");
  await plan.getByLabel("المبلغ", { exact: true }).fill("25");
  await plan.getByRole("button", { name: "تأكيد العملية" }).click();
  await expect(plan).toContainText("٥٥٫٠٠");
  expect(
    commands.some(
      (c) => c.p_action === "spend" && c.p_data.amount_minor === 2500,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "الحسابات", exact: true }).click();
  await page
    .getByText("إضافة دين / مستحق / تقسيط / جمعية", { exact: true })
    .click();
  await page.getByLabel("العنوان", { exact: true }).fill("دين اختبار");
  await page.getByLabel("إجمالي الأصل / إجمالي مساهمات الجمعية").fill("100");
  await page.getByRole("button", { name: "حفظ الالتزام وجدوله" }).click();
  await page.getByRole("button", { name: "دين اختبار · دين عليّ" }).click();
  const settlement = page.locator('form:has(input[name="schedule_id"])');
  await settlement.getByLabel("المبلغ", { exact: true }).fill("20");
  await settlement.getByRole("button", { name: "تسجيل سداد / تحصيل" }).click();
  await expect(page.getByText("الأصل المتبقي:").first()).toContainText("٨٠٫٠٠");
  await page.getByLabel("مبلغ سداد البطاقة").fill("5");
  await page.getByRole("button", { name: "سداد البطاقة", exact: true }).click();
  expect(
    commands.some(
      (c) => c.p_action === "repay_card" && c.p_data.amount_minor === 500,
    ),
  ).toBe(true);
  await page
    .getByText("إغلاق كشف حساب من دفتر الأستاذ", { exact: true })
    .click();
  await page.getByLabel("بداية الدورة").fill("2026-01-01");
  await page.getByLabel("نهاية الدورة").fill("2026-01-31");
  await page.getByLabel("تاريخ سداد الكشف").fill("2026-02-20");
  await page.getByRole("button", { name: "حفظ الكشف" }).click();
  await expect(page.getByText(/كشف 2026-01-31/)).toBeVisible();
  await page.getByRole("button", { name: "الإعدادات" }).click();
  await page
    .getByText("استيراد Monthly Supplies من Notion", { exact: true })
    .click();
  const importFile = {
    format: "my-money-notion-review-v1",
    source_url: "https://www.notion.so/test",
    rows: [
      {
        source_id: "source-test",
        title: "بند مراجعة",
        amount: "10",
        month: "2026-11",
        due_date: "2026-11-20",
        kind: "requirement",
        mode: "direct",
        priority: 2,
        recurring: false,
      },
    ],
  };
  await page.getByLabel("ملف مراجعة Notion").setInputFiles({
    name: "review.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(importFile)),
  });
  await expect(
    page.getByRole("button", { name: "حفظ دفعة المراجعة" }),
  ).toBeDisabled();
  await page.getByLabel("اختيار هذا البند").check();
  await page.getByLabel("راجعت المبالغ كقيم نهائية").check();
  await page.getByRole("button", { name: "حفظ دفعة المراجعة" }).click();
  await expect(
    page.getByRole("button", { name: "تطبيق الاستيراد" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "تطبيق الاستيراد" }).click();
  await expect(page.getByText(/تم التطبيق/)).toBeVisible();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "تنزيل نسخة JSON كاملة" }).click();
  const file = await downloading;
  const path = testInfo.outputPath("synthetic-backup.json");
  await file.saveAs(path);
  expect(
    (await verifyBackup(JSON.parse(await readFile(path, "utf8")))).user_id,
  ).toBe(uid);
  await page.getByText("استعادة نسخة مع مراجعة", { exact: true }).click();
  await page.getByLabel("ملف النسخة", { exact: true }).setInputFiles(path);
  await expect(
    page.getByRole("button", { name: "تأكيد الاستعادة" }),
  ).toBeDisabled();
  await page.getByLabel("راجعت النسخة وأوافق على إضافتها").check();
  await page.getByRole("button", { name: "تأكيد الاستعادة" }).click();
  expect(commands.some((c) => c.p_action === "restore")).toBe(true);
  await page.getByRole("button", { name: "التقارير", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "التقارير والتوقعات" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("an uncertain committed save is resolved after reopening without a duplicate", async ({
  page,
}) => {
  const accounts: any[] = [];
  const transactions: any[] = [];
  let resolved = 0;
  await page.route("https://fixture.supabase.co/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const reply = (body: unknown) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    if (path === "/auth/v1/token")
      return reply({
        access_token: "fixture-token",
        refresh_token: "fixture-refresh",
        expires_in: 3600,
        token_type: "bearer",
        user: {
          id: uid,
          email: "test@example.test",
          app_metadata: {},
          user_metadata: {},
          aud: "authenticated",
          created_at: new Date().toISOString(),
        },
      });
    if (path.endsWith("/is_owner")) return reply(true);
    if (path.endsWith("/finance_report"))
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: "{}",
      });
    if (path.endsWith("/account_balances")) return reply(accounts);
    if (path.endsWith("/transactions")) return reply(transactions);
    if (path.endsWith("/post_transaction")) {
      const p = route.request().postDataJSON();
      accounts.push({
        id: "cash",
        name: p.p_account_name,
        kind: "cash",
        balance_minor: String(p.p_amount),
      });
      transactions.push({
        id: "committed",
        kind: "opening",
        amount_minor: p.p_amount,
        description: "",
        source_id: null,
        destination_id: "cash",
        created_at: new Date().toISOString(),
      });
      await route.abort("failed");
      return;
    }
    if (path.endsWith("/resolve_request")) {
      resolved++;
      return reply({ status: "confirmed", transaction_id: "committed" });
    }
    return reply([]);
  });
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("test@example.test");
  await page.getByLabel("كلمة المرور").fill("fixture-password");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
  await page.getByRole("button", { name: "＋ حساب جديد", exact: true }).click();
  await page.getByLabel("اسم الحساب").fill("حساب مؤكد");
  await page.getByLabel("الرصيد الافتتاحي").fill("10");
  await page.getByRole("button", { name: "حفظ", exact: true }).click();
  await expect(page.getByText(/لم يتأكد الحفظ/)).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "فحص العملية السابقة" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "فحص العملية السابقة" }).click();
  await expect(page.getByText(/تأكد الحفظ على الخادم/)).toBeVisible();
  expect(resolved).toBe(1);
  expect(transactions).toHaveLength(1);
  await expect(
    page.getByRole("button", { name: "فحص العملية السابقة" }),
  ).toHaveCount(0);
});
