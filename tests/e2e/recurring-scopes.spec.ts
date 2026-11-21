import { test, expect } from "@playwright/test";
import { salaryFixture, login } from "./salary-fixture";
for (const scope of ["month", "forward", "series"])
  test(`recurring scope ${scope}: explicit default, impact preview, exceptions and exact backend payload`, async ({
    page,
  }) => {
    const oldWrites = await salaryFixture(page, {
      notesEnabled: true,
      recurringEnabled: true,
    });
    const edits: Record<string, unknown>[] = [];
    const previews: Record<string, unknown>[] = [];
    await page.route(
      "https://fixture.supabase.co/rest/v1/rpc/recurring_edit_preview",
      async (route) => {
        const data = route.request().postDataJSON().p_data;
        previews.push(data);
        await route.fulfill({
          json: {
            version: 13,
            token: "fixture-preview-token",
            scope: data.scope,
            from_month: data.month,
            through_month: data.scope === "month" ? data.month : null,
            unlimited: data.scope !== "month",
            eligible: true,
            changed_fields: ["amount_minor"],
            historical_before: data.month,
            override_policy: data.override_policy,
            protected_months: [{ month: data.month, reason: "paid" }],
            override_conflicts: [
              { month: data.month, fields: ["amount_minor"] },
            ],
          },
        });
      },
    );
    await page.route(
      "https://fixture.supabase.co/rest/v1/rpc/recurring_edit_command",
      async (route) => {
        edits.push(route.request().postDataJSON());
        await route.fulfill({
          json: { saved: true, series_id: "notes-series" },
        });
      },
    );
    await login(page);
    await page.getByRole("button", { name: "الميزانية", exact: true }).click();
    await page
      .locator(".budget-tile")
      .getByRole("button", { name: "تعديل", exact: true })
      .click();
    const dialog = page.getByRole("dialog");
    const scopeSelect = dialog.getByRole("group", {
      name: "نطاق تعديل الالتزام المتكرر",
    });
    await expect(
      scopeSelect.getByRole("radio", {
        name: "هذا الشهر وكل الشهور القادمة",
        exact: true,
      }),
    ).toBeChecked();
    await expect(scopeSelect.getByRole("radio")).toHaveCount(3);
    await scopeSelect.locator('input[value="' + scope + '"]').check();
    await dialog.getByLabel("المبلغ · ج.م", { exact: true }).fill("2500");
    await dialog
      .getByRole("button", { name: "معاينة التعديل قبل الحفظ", exact: true })
      .click();
    const preview = dialog.getByRole("region", {
      name: "معاينة تأثير التعديل",
    });
    await expect(preview).toBeVisible();
    expect(edits).toHaveLength(0);
    expect(oldWrites).toHaveLength(0);
    expect(previews[0].scope).toBe(scope);
    await preview.getByText("شهور محمية: 1").click();
    await expect(preview).toContainText("به دفعة مؤكدة أو جزئية");
    await page.setViewportSize({ width: 320, height: 844 });
    expect(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await dialog.getByLabel("المبلغ · ج.م", { exact: true }).fill("2600");
    await expect(preview).toHaveCount(0);
    await dialog
      .getByRole("button", { name: "معاينة التعديل قبل الحفظ", exact: true })
      .click();
    await expect(preview).toBeVisible();
    await dialog
      .getByRole("button", {
        name: "تأكيد حفظ التعديل بهذا النطاق",
        exact: true,
      })
      .click();
    await expect(dialog).not.toBeVisible();
    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({
      p_action: "edit",
      p_data: {
        scope,
        amount_minor: 260000,
        expected: "fixture-preview-token",
        series_id: "notes-series",
        override_policy: "replace_changed",
      },
    });
  });

test("changing a field invalidates a preview and unapplied migration cannot silently fall back", async ({
  page,
}) => {
  await salaryFixture(page, { notesEnabled: true });
  await login(page);
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  await page
    .locator(".budget-tile")
    .getByRole("button", { name: "تعديل", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("تحديث قاعدة البيانات 013");
  await expect(
    dialog.getByRole("button", { name: "معاينة التعديل قبل الحفظ" }),
  ).toBeDisabled();
  await dialog
    .getByRole("button", { name: "إغلاق الإضافة", exact: true })
    .click();
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await page.getByRole("button", { name: "Budget", exact: true }).click();
  await page
    .locator(".budget-tile")
    .getByRole("button", { name: "Edit", exact: true })
    .click();
  await expect(
    page.getByRole("radio", {
      name: "This month and all future months",
      exact: true,
    }),
  ).toBeChecked();
});

test("recurring note shortcut uses the same three-scope preview editor", async ({
  page,
}) => {
  const writes = await salaryFixture(page, {
    notesEnabled: true,
    recurringEnabled: true,
  });
  await login(page);
  await page.getByRole("button", { name: "الميزانية", exact: true }).click();
  await page
    .locator(".budget-tile")
    .getByRole("button", { name: "تعديل الملاحظات", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("radio", {
      name: "هذا الشهر وكل الشهور القادمة",
      exact: true,
    }),
  ).toBeChecked();
  await expect(
    dialog.getByLabel("ملاحظات (اختياري)", { exact: true }),
  ).toHaveValue(/English notes/);
  await expect(
    dialog.getByRole("button", {
      name: "معاينة التعديل قبل الحفظ",
      exact: true,
    }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});
