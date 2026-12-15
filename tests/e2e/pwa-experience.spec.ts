import { revealControl } from "./disclosure-helpers";
import { test, expect } from "@playwright/test";
import { salaryFixture, login } from "./salary-fixture";
test("Safari keeps page zoom and normal scrolling without installed-app restrictions", async ({
  page,
}) => {
  await salaryFixture(page);
  await login(page);
  await expect(page.locator("html")).toHaveAttribute(
    "data-app-mode",
    "browser",
  );
  expect(
    await page.locator('meta[name="viewport"]').getAttribute("content"),
  ).toBe("width=device-width,initial-scale=1,viewport-fit=cover");
  await expect(page.locator("html")).toHaveCSS("touch-action", "auto");
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  await expect(page.getByLabel("السماح بالتكبير بإصبعين")).toHaveCount(0);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
});
test("standalone gestures, optional pinch zoom, readable forms and narrow layouts preserve financial data", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "standalone", {
      value: true,
      configurable: true,
    }),
  );
  const writes = await salaryFixture(page, { notesEnabled: true });
  await login(page);
  await expect(page.locator("html")).toHaveAttribute(
    "data-app-mode",
    "standalone",
  );
  await expect(page.locator("html")).toHaveCSS("touch-action", "pan-x pan-y");
  await page.getByRole("button", { name: "الإعدادات", exact: true }).click();
  const pinch = page.getByLabel("السماح بالتكبير بإصبعين", { exact: true });
  await pinch.check();
  await expect(page.locator("html")).toHaveCSS("touch-action", "manipulation");
  await page.reload();
  await expect(pinch).toBeChecked();
  await pinch.uncheck();
  for (const language of ["ar", "en"]) {
    await page
      .locator('select[aria-label="اللغة"],select[aria-label="Language"]')
      .selectOption(language);
    for (const size of ["normal", "large", "extra-large"]) {
      await page
        .locator('select[aria-label="حجم النص"],select[aria-label="Text size"]')
        .selectOption(size);
      for (const [width, height] of [
        [320, 568],
        [375, 667],
        [390, 844],
        [430, 932],
        [844, 390],
        [1280, 800],
      ]) {
        await page.setViewportSize({ width, height });
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `${language}/${size}/${width}`,
        ).toBe(true);
        const app = await page.locator(".salary-app").boundingBox();
        expect(app!.width).toBeLessThanOrEqual(1040);
        const nav = await page.locator(".salary-nav").boundingBox();
        expect(nav!.x).toBeGreaterThanOrEqual(-1);
        expect(nav!.x + nav!.width).toBeLessThanOrEqual(width + 1);
      }
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Smart Add", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const notes = dialog.getByLabel("Notes (optional)", { exact: true });
  await revealControl(notes);
  await notes.fill("Keyboard test\nسطر جديد");
  expect(
    await notes.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(16);
  // Emulate only the visual viewport signal; this is not a physical iOS keyboard test.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, "height", {
      configurable: true,
      value: 350,
    });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect(page.locator("html")).toHaveAttribute(
    "data-keyboard-open",
    "true",
  );
  await expect(page.locator(".salary-nav")).toBeHidden();
  expect(
    await dialog.evaluate((el) => parseFloat(getComputedStyle(el).maxHeight)),
  ).toBeLessThanOrEqual(350);
  const bounds = await dialog.boundingBox();
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(351);
  await expect(notes).toHaveValue("Keyboard test\nسطر جديد");
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, "height", {
      configurable: true,
      value: 844,
    });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect(page.locator("html")).toHaveAttribute(
    "data-keyboard-open",
    "false",
  );
  await dialog
    .getByRole("button", { name: "Close Smart Add", exact: true })
    .click();
  await expect(page.locator(".salary-nav")).toBeVisible();
  expect(writes).toEqual([]);
});
