import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  testMatch: [
    "salary-live.spec.ts",
    "income-live.spec.ts",
    "credit-live.spec.ts",
    "repayment-live.spec.ts",
    "recurring-live.spec.ts",
  ],
  timeout: 90000,
  workers: 1,
  use: {
    ...devices["iPhone 13"],
    browserName: "chromium",
    baseURL: "http://127.0.0.1:5176",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run build:trial && npm run preview -- --port 5176",
    url: "http://127.0.0.1:5176",
    timeout: 120000,
    env: {
      VITE_SUPABASE_URL: "https://fixture.supabase.co",
      VITE_SUPABASE_ANON_KEY: "sb_publishable_testFixtureOnly",
      MY_MONEY_BUILD_DIR: "dist-e2e",
    },
  },
});
