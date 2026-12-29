import type { Locator } from "@playwright/test";
/** Exercise the actual disclosure controls, outermost first; never mutate DOM visibility. */
export async function revealControl(control: Locator) {
  await control.waitFor({ state: "attached" });
  while (true) {
    const summary = control.locator(
      "xpath=ancestor::details[not(@open)][last()]/summary",
    );
    if (!(await summary.count())) break;
    await summary.click();
  }
}
export async function openFormOptions(dialog: Locator) {
  while (true) {
    const summary = dialog
      .locator("details.progressive-details:not([open]) > summary")
      .first();
    if (!(await summary.count())) break;
    await summary.click();
  }
}
