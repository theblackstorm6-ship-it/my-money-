import type { Page } from "@playwright/test";
export async function salaryFixture(page: Page, { failLogin = false } = {}) {
  const writes: { action: string; data: unknown }[] = [];
  await page.route("https://fixture.supabase.co/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    const reply = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(data),
      });
    if (path.startsWith("/auth/")) {
      if (failLogin)
        return reply(
          {
            error: "invalid_grant",
            error_description: "Invalid login credentials",
          },
          400,
        );
      return reply({
        access_token: "test-token",
        refresh_token: "test-refresh",
        expires_in: 3600,
        token_type: "bearer",
        user: {
          id: "11111111-1111-4111-8111-111111111111",
          email: "test@example.test",
          app_metadata: {},
          user_metadata: {},
          aud: "authenticated",
          created_at: new Date().toISOString(),
        },
      });
    }
    if (path.endsWith("/is_owner")) return reply(true);
    if (path.endsWith("/salary_snapshot")) {
      const p = route.request().postDataJSON();
      return reply({
        month: p.p_month,
        estimated_income_minor: "1000000",
        effective_income_minor: "1000000",
        essential_minor: "200000",
        optional_minor: "0",
        card_commitment_minor: "0",
        card_outstanding_minor: "0",
        remaining_minor: "800000",
        safe_minor: "750000",
        buffer_minor: "50000",
        unconfigured_card_minor: "0",
        overdue_minor: "0",
        items: [],
        credit_dues: [],
        profiles: [],
        payments: [],
        overdue: [],
        notifications: [],
        scenario_effects: [],
        legacy_schedules: [],
        existing_installments: [],
      });
    }
    if (path.endsWith("/salary_command")) {
      const p = route.request().postDataJSON();
      writes.push({ action: p.p_action, data: p.p_data });
      return reply({ id: "test-command" });
    }
    if (path.endsWith("/finance_report"))
      return reply({
        balance_as_of: "2026-11-17",
        cash_minor: "0",
        card_liability_minor: "0",
        debt_minor: "0",
        receivable_minor: "0",
        association_net_minor: "0",
        net_worth_minor: "0",
        reserved_minor: "0",
        safe_to_spend_minor: "0",
        unreserved_requirements_minor: "0",
        due_principal_minor: "0",
        actual_income_minor: "0",
        actual_expense_minor: "0",
        actual_surplus_minor: "0",
        expected_income_minor: "0",
        expected_expense_minor: "0",
        expected_surplus_minor: "0",
        daily: [],
        forecast: [],
        transactions: [],
        transaction_count: 0,
      });
    return reply([]);
  });
  return writes;
}
export async function login(page: Page) {
  await page.goto("/");
  await page.getByLabel("البريد الإلكتروني").fill("test@example.test");
  await page.getByLabel("كلمة المرور").fill("test-only-login");
  await page.getByRole("button", { name: "تسجيل الدخول", exact: true }).click();
}
