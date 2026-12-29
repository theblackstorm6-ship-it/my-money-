import { test, expect } from "@playwright/test";
import { salaryFixture, login } from "./salary-fixture";

test("readable text sizes persist without financial writes and fit narrow phones in both languages", async ({
  page,
}) => {
  const writes = await salaryFixture(page);
  await login(page);
  await expect(page.locator("html")).toHaveAttribute("data-text-size", "large");
  expect(
    await page.locator("html").evaluate((el) => getComputedStyle(el).fontSize),
  ).toBe("17px");
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  for (const [size, pixels] of [
    ["normal", "16px"],
    ["large", "17px"],
    ["extra-large", "19px"],
  ]) {
    await page.getByLabel("حجم النص", { exact: true }).selectOption(size);
    expect(
      await page
        .locator("html")
        .evaluate((el) => getComputedStyle(el).fontSize),
    ).toBe(pixels);
  }
  await page.reload();
  await expect(page.getByLabel("حجم النص", { exact: true })).toHaveValue(
    "extra-large",
  );
  for (const language of ["ar", "en"]) {
    await page
      .locator('select[aria-label="اللغة"], select[aria-label="Language"]')
      .selectOption(language);
    for (const theme of ["light", "dark"]) {
      await page
        .locator('select[aria-label="المظهر"], select[aria-label="Appearance"]')
        .selectOption(theme);
      for (const width of [320, 375, 390, 430]) {
        await page.setViewportSize({ width, height: 844 });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `${language}/${theme}/${width}`,
        ).toBe(true);
      }
    }
  }
  await page.getByRole("button", { name: "Home", exact: true }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Smart Add", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const sizes = await page
    .getByRole("dialog")
    .locator("input, select, textarea")
    .evaluateAll((els) =>
      els.map((el) => parseFloat(getComputedStyle(el).fontSize)),
    );
  expect(sizes.every((size) => size >= 16)).toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close Smart Add", exact: true })
    .click();
  for (const language of ["en", "ar"]) {
    await page
      .getByRole("button", {
        name: language === "en" ? "Settings" : "الإعدادات",
        exact: true,
      })
      .click();
    await page
      .locator('select[aria-label="اللغة"], select[aria-label="Language"]')
      .selectOption(language);
    for (const width of [320, 430]) {
      await page.setViewportSize({ width, height: 844 });
      for (const tab of language === "en"
        ? ["Home", "Budget", "Cards", "Wishlist"]
        : ["الرئيسية", "الميزانية", "البطاقات", "الرغبات"]) {
        await page.getByRole("button", { name: tab, exact: true }).click();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `${language}/${width}/${tab}`,
        ).toBe(true);
      }
    }
    if (language === "en") {
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByLabel("Language", { exact: true }).selectOption("ar");
    }
  }
  await page.screenshot({
    path: "/tmp/my-money-large-text.png",
    fullPage: true,
  });
  expect(writes).toEqual([]);
});
