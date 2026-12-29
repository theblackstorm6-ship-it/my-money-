import type { Page } from "@playwright/test";
export async function salaryFixture(
  page: Page,
  {
    failLogin = false,
    withCard = false,
    notesEnabled = false,
    empty = false,
    recurringEnabled = false,
    creditEnabled = false,
    homeReady = true,
    unallocated = false,
    dated = false,
  } = {},
) {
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
      const snapshot = {
        ux_version: 9,
        ...(recurringEnabled ? { recurring_edit_version: 13 } : {}),
        ...(notesEnabled
          ? {
              notes_version: 10,
              notes: [
                {
                  entity: "salary_rule",
                  target_id: "notes-series",
                  effective_from: "0001-01-01",
                  scope: "forward",
                  notes:
                    "ملاحظات اختبار\nEnglish notes\n<img src=x onerror=alert(1)>\nFourth line",
                },
              ],
            }
          : {}),
        cards_hidden: false,
        archived_card_ids: [],
        income_breakdown: {
          base_minor: "1000000",
          adjustments_minor: "0",
          bonuses_minor: "0",
          additional_minor: "0",
          collections_minor: "0",
          total_minor: "1000000",
          effective_total_minor: "1000000",
          components: [],
        },
        income_history: [],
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
        items: notesEnabled
          ? [
              {
                id: "notes-item",
                series_id: "notes-series",
                month: p.p_month,
                title: "Notes obligation",
                kind: "obligation",
                income_type: "additional",
                amount_minor: "200000",
                paid_minor: "0",
                settled_minor: "0",
                remaining_minor: "200000",
                effective_income_minor: "0",
                essential: true,
                emoji: "budget",
                payment_channel: "cash",
                method: "cash",
                card_id: null,
                periods: 1,
                due_day: 1,
                due_date: p.p_month,
                recurring: true,
                closed: false,
              },
            ]
          : [],
        credit_dues: [],
        profiles:
          withCard || creditEnabled
            ? [
                {
                  card_id: "test-card",
                  name: "بطاقة اختبار",
                  limit_minor: 100000,
                  available_minor: "100000",
                  balance_minor: "0",
                  statement_day: 20,
                  due_day: 10,
                  due_offset: 1,
                  opening_minor: 0,
                  opening_due: p.p_month,
                  unallocated_remaining_minor: "0",
                  unallocated_gross_minor: "0",
                  advance_fee_minor: 0,
                  advance_fee_bps: 0,
                  advance_interest_minor: 0,
                },
              ]
            : [],
        payments: [],
        overdue: [],
        notifications: [],
        scenario_effects: [],
        legacy_schedules: [],
        existing_installments: [],
      };
      if (creditEnabled) {
        Object.assign(snapshot, {
          credit_workflow_version: 11,
          repayment_version: 14,
          planner_version: 12,
          card_commitment_minor: "30000",
          card_outstanding_minor: "25000",
          remaining_minor: "770000",
          credit_dues: [
            {
              id: "purchase-due",
              event_id: "purchase-event",
              card_id: "test-card",
              title: "شراء اختبار",
              due_date: p.p_month,
              gross_minor: "15000",
              remaining_minor: "10000",
              source: "posted",
            },
            {
              id: "installment-due",
              event_id: "installment-event",
              card_id: "test-card",
              title: "قسط اختبار",
              due_date: p.p_month,
              gross_minor: "15000",
              remaining_minor: "15000",
              source: "posted",
            },
          ],
        });
        Object.assign(snapshot.profiles[0], {
          balance_minor: "-25000",
          available_minor: "75000",
        });
      }
      if (dated) {
        const paid = (id: string, title: string, day: string, at: string) => ({
          id,
          title,
          source: "salary",
          series_id: id,
          transaction_id: id,
          amount_minor: "10000",
          payment_channel: "cash",
          payment_date: day,
          created_at: at,
          reversed: false,
          income: false,
        });
        Object.assign(snapshot, {
          payments: [
            paid("first", "أول دفعة", "2026-12-02", "2026-12-02T09:00:00Z"),
            paid(
              "back",
              "دفعة بتاريخ قديم",
              "2026-12-01",
              "2026-12-20T09:00:00Z",
            ),
            paid("last", "آخر دفعة", "2026-12-09", "2026-12-09T09:00:00Z"),
          ],
        });
      }
      if (empty)
        return reply({
          ...snapshot,
          home_summary: {
            version: 15,
            cash_minor: "0",
            debit_minor: "0",
            credit_minor: "0",
            credit_cash_minor: "0",
            credit_debit_minor: "0",
            commitments_minor: "0",
            remaining_minor: "0",
          },
          allocation: {
            cash_planned_minor: "0",
            cash_paid_minor: "0",
            cash_required_minor: "0",
            debit_planned_minor: "0",
            debit_paid_minor: "0",
            debit_required_minor: "0",
            bank_planned_minor: "0",
            bank_paid_minor: "0",
            bank_required_minor: "0",
            total_planned_minor: "0",
            projected_income_minor: "0",
            projected_remaining_minor: "0",
            lines: [],
          },
          estimated_income_minor: "0",
          effective_income_minor: "0",
          essential_minor: "0",
          optional_minor: "0",
          remaining_minor: "0",
          safe_minor: "0",
          buffer_minor: "0",
          items: [],
          payments: [],
          profiles: [],
          income_breakdown: {
            base_minor: "0",
            adjustments_minor: "0",
            bonuses_minor: "0",
            additional_minor: "0",
            collections_minor: "0",
            total_minor: "0",
            effective_total_minor: "0",
            components: [],
          },
        });
      if (homeReady)
        Object.assign(snapshot, {
          home_summary: {
            version: 15,
            cash_minor: "200000",
            debit_minor: snapshot.card_commitment_minor,
            credit_minor: snapshot.card_commitment_minor,
            credit_cash_minor: "0",
            credit_debit_minor: snapshot.card_commitment_minor,
            commitments_minor: (
              200000n + BigInt(snapshot.card_commitment_minor)
            ).toString(),
            remaining_minor: snapshot.remaining_minor,
          },
        });
      return reply(snapshot);
    }
    if (creditEnabled && path.endsWith("/credit_repayment_state"))
      return reply({
        version: 11,
        repayment_version: 14,
        as_of: "2026-12-05",
        record_count: 0,
        unallocated_minor: unallocated ? "15400" : "0",
        unallocated_payments: unallocated
          ? [
              {
                id: "pay-154",
                event_date: "2026-12-03",
                remaining_minor: "15400",
              },
            ]
          : [],
        events: [],
        statement: null,
        next_closing: "2027-01-20",
        next_due: "2027-01-01",
        profile: {
          card_id: "test-card",
          name: "بطاقة اختبار",
          balance_minor: "-25000",
          available_minor: "75000",
          limit_minor: "100000",
        },
        targets: [
          {
            id: "purchase-due",
            event_id: "purchase-event",
            title: "شراء اختبار",
            kind: "purchase",
            due_date: "2027-01-01",
            purchase_date: dated ? "2026-12-08" : "2026-12-01",
            original_minor: "15000",
            gross_minor: "15000",
            remaining_minor: "10000",
            paid_minor: "5000",
            sequence: 1,
            periods: 1,
          },
          {
            id: "installment-due",
            event_id: "installment-event",
            title: "قسط اختبار",
            kind: "installment",
            due_date: "2027-01-01",
            purchase_date: "2026-12-01",
            original_minor: "45000",
            gross_minor: "15000",
            remaining_minor: "15000",
            paid_minor: "0",
            sequence: 1,
            periods: 3,
          },
        ],
      });
    if (dated && path.endsWith("/credit_events"))
      return reply([
        { id: "installment-event", event_date: "2026-12-01" },
        {
          id: "purchase-event",
          event_date: "2026-12-10",
          purchase_date: "2026-12-08",
        },
      ]);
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
