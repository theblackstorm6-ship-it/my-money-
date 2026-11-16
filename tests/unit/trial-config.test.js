import { describe, it, expect } from "vitest";
import { validateTrialConfig } from "../../scripts/trial-config.mjs";
const config = {
  VITE_SUPABASE_URL: "https://example.supabase.co",
  VITE_SUPABASE_ANON_KEY: "sb_publishable_testOnly",
};
const jwt = (role) =>
  `header.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.signature`;
describe("trial build configuration", () => {
  it("accepts public publishable and legacy anon keys", () => {
    expect(() => validateTrialConfig(config)).not.toThrow();
    expect(() =>
      validateTrialConfig({ ...config, VITE_SUPABASE_ANON_KEY: jwt("anon") }),
    ).not.toThrow();
  });
  it("requires both settings for deployment", () => {
    expect(() => validateTrialConfig({})).toThrow();
    expect(() =>
      validateTrialConfig(
        { VITE_SUPABASE_URL: config.VITE_SUPABASE_URL },
        true,
      ),
    ).toThrow();
    expect(() => validateTrialConfig({}, true)).not.toThrow();
  });
  it.each([
    "sb_secret_doNotExpose",
    jwt("service_role"),
    jwt("authenticated"),
    "placeholder",
  ])("rejects unsafe or invalid keys without echoing them", (key) => {
    let message = "";
    try {
      validateTrialConfig({ ...config, VITE_SUPABASE_ANON_KEY: key });
    } catch (e) {
      message = e.message;
    }
    expect(message).toContain("publishable");
    expect(message).not.toContain(key);
  });
  it.each([
    "http://example.supabase.co",
    "https://user:password@example.supabase.co",
    "https://example.supabase.co/path",
    "https://example.supabase.co?key=secret",
    "https://custom.example.com",
  ])("rejects incompatible endpoint", (url) =>
    expect(() =>
      validateTrialConfig({ ...config, VITE_SUPABASE_URL: url }),
    ).toThrow(),
  );
});
