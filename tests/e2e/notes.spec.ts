import { test, expect } from "@playwright/test";
import { salaryFixture, login } from "./salary-fixture";
test("multiline notes and all Smart Add forms respect English, narrow phones and Extra Large text", async ({
  page,
}) => {
  const writes = await salaryFixture(page, {
    withCard: true,
    notesEnabled: true,
  });
  await login(page);
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page
    .getByLabel("حجم النص", { exact: true })
    .selectOption("extra-large");
  await page.getByLabel("اللغة", { exact: true }).selectOption("en");
  await page.getByRole("button", { name: "Budget", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 844 });
  const item = page
    .locator(".budget-tile")
    .filter({
      has: page.getByRole("heading", { name: "Notes obligation", exact: true }),
    });
  await expect(item.locator(".note-text")).toContainText(
    "<img src=x onerror=alert(1)>",
  );
  await expect(item.locator("img")).toHaveCount(0);
  await expect(item.locator(".note-text")).toHaveCSS("-webkit-line-clamp", "2");
  await item.getByRole("button", { name: "Expand", exact: true }).click();
  await expect(item.locator(".note-text")).toHaveClass(/expanded/);
  await item.getByRole("button", { name: "Collapse", exact: true }).click();
  await item.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByLabel("Notes (optional)", { exact: true }),
  ).toHaveValue(/English notes/);
  await page
    .getByRole("button", { name: "Close Smart Add", exact: true })
    .click();
  for (const operation of [
    "withdrawal",
    "salary",
    "income",
    "obligation",
    "contribution",
    "optional",
    "credit_purchase",
    "credit_installment",
    "credit_advance",
    "credit_repay",
    "credit_opening",
    "credit_configure",
    "wish_create",
    "account",
  ]) {
    await page.getByRole("button", { name: "Smart Add", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("What would you like to add?")
      .selectOption(operation);
    const notes = dialog.getByLabel("Notes (optional)", { exact: true });
    await expect(notes).toBeEnabled();
    expect(
      await notes.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
    ).toBeGreaterThanOrEqual(16);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      operation,
    ).toBe(true);
    await page
      .getByRole("button", { name: "Close Smart Add", exact: true })
      .click();
  }
  expect(writes).toEqual([]);
});
test("unmigrated production remains usable and does not silently accept unsaved notes", async ({
  page,
}) => {
  await salaryFixture(page);
  await login(page);
  await page.getByRole("button", { name: "إضافة ذكية", exact: true }).click();
  const field = page
    .getByRole("dialog")
    .getByLabel("ملاحظات (اختياري)", { exact: true });
  await expect(field).toBeDisabled();
  await expect(page.getByRole("dialog")).toContainText("010");
});
