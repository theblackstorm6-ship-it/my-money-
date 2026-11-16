import { test, expect } from "@playwright/test";
test("production shell precaches assets, survives offline, and excludes private API responses", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller))
    .toBe(true);
  const manifest = await page.request.get("/manifest.webmanifest");
  const m = await manifest.json();
  expect(m.name).toBe("My Money");
  expect(m.display).toBe("standalone");
  await page.route("**/rest/v1/private", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: '{"private":"isolated-test-fixture"}',
    }),
  );
  await page.evaluate(async () => {
    await fetch("/rest/v1/private", {
      headers: { Authorization: "Bearer test-only" },
    });
  });
  const urls = await page.evaluate(async () => {
    const names = await caches.keys();
    return (
      await Promise.all(
        names.map(async (name) =>
          (await (await caches.open(name)).keys()).map(
            (r) => new URL(r.url).pathname,
          ),
        ),
      )
    ).flat();
  });
  expect(urls.some((p) => p.endsWith(".js") && p.startsWith("/assets/"))).toBe(
    true,
  );
  expect(urls.some((p) => p.endsWith(".css") && p.startsWith("/assets/"))).toBe(
    true,
  );
  expect(urls).not.toContain("/rest/v1/private");
  await context.setOffline(true);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "بداية منظمة لأموالك." }),
  ).toBeVisible();
  await expect(page.getByRole("status")).toContainText("غير متصل");
});
