export function validateTrialConfig(env, allowUnconfigured = false) {
  const url = (env.VITE_SUPABASE_URL ?? "").trim();
  const key = (env.VITE_SUPABASE_ANON_KEY ?? "").trim();
  if (!url && !key && allowUnconfigured) return;
  if (!url || !key)
    throw new Error(
      "Set both VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in the build environment.",
    );
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("VITE_SUPABASE_URL must be a valid project URL.");
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    !["", "/"].includes(parsed.pathname)
  ) {
    throw new Error(
      "The trial project URL must use HTTPS, without credentials, path, query or fragment.",
    );
  }
  if (!/^[a-z0-9-]+\.supabase\.co$/.test(parsed.hostname))
    throw new Error(
      "Trial hosting currently supports standard *.supabase.co project URLs; configure CSP explicitly before using a custom backend domain.",
    );
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return;
  try {
    const parts = key.split(".");
    if (
      parts.length === 3 &&
      JSON.parse(Buffer.from(parts[1], "base64url").toString()).role === "anon"
    )
      return;
  } catch {
    /* Never include the supplied key in an error. */
  }
  throw new Error(
    "Use a Supabase publishable key or legacy anon JWT only. Secret and service-role keys must never enter a frontend build.",
  );
}
