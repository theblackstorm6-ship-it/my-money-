import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  use: { ...devices["iPhone 13"], browserName: "chromium" },
  webServer: [
    {
      command: "npm run dev -- --port 5173",
      url: "http://127.0.0.1:5173",
      env: { VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
    },
    {
      command: "npm run dev -- --port 5174",
      url: "http://127.0.0.1:5174",
      env: {
        VITE_SUPABASE_URL: "https://fixture.supabase.co",
        VITE_SUPABASE_ANON_KEY: "test-public-key",
      },
    },
    {
      command: "npm run build && npm run preview -- --port 5175",
      url: "http://127.0.0.1:5175",
      env: { VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
    },
  ],
  projects: [
    {
      name: "unconfigured-mobile",
      testMatch: "shell.spec.ts",
      use: { baseURL: "http://127.0.0.1:5173" },
    },
    {
      name: "workflow-mobile-contract",
      testMatch: "workflow.spec.ts",
      use: { baseURL: "http://127.0.0.1:5174" },
    },
    {
      name: "production-pwa",
      testMatch: "pwa.spec.ts",
      use: { baseURL: "http://127.0.0.1:5175" },
    },
  ],
});
