// Public URL only. Never accepts credentials or sends financial/auth requests.
const input = process.argv[2];
let base;
try {
  base = new URL(input);
  if (
    base.protocol !== "https:" ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== "/"
  )
    throw new Error();
} catch {
  console.error(
    "Usage: npm run check:deployment -- https://YOUR-SITE.netlify.app/ (HTTPS origin only)",
  );
  process.exit(1);
}
let failed = false;
function check(label, ok) {
  console.log(`${ok ? "PASS" : "FAIL"}: ${label}`);
  if (!ok) failed = true;
}
async function get(path) {
  const response = await fetch(new URL(path, base), {
    signal: AbortSignal.timeout(15000),
    redirect: "follow",
    cache: "no-store",
  });
  if (
    !response.ok ||
    new URL(response.url).protocol !== "https:" ||
    new URL(response.url).origin !== base.origin
  )
    throw new Error("Unavailable resource or unexpected redirect");
  return response;
}
try {
  const home = await get("/"),
    html = await home.text(),
    csp = home.headers.get("content-security-policy") ?? "";
  check(
    "HTTPS application shell",
    html.includes('id="root"') && html.includes('dir="rtl"'),
  );
  check(
    "CSP includes Supabase connectivity and frame protection",
    csp.includes("https://*.supabase.co") &&
      csp.includes("frame-ancestors 'none'"),
  );
  check(
    "nosniff and HSTS headers",
    home.headers.get("x-content-type-options") === "nosniff" &&
      (home.headers.get("strict-transport-security") ?? "").includes(
        "max-age=",
      ),
  );
  check(
    "HTML revalidates",
    /no-cache|no-store/.test(home.headers.get("cache-control") ?? ""),
  );
  const m = await (await get("/manifest.webmanifest")).json();
  check(
    "standalone My Money manifest",
    m.name === "My Money" &&
      m.display === "standalone" &&
      m.start_url === "/" &&
      m.dir === "rtl",
  );
  check(
    "install and maskable icons declared",
    [192, 512].every((size) =>
      m.icons?.some((i) => i.sizes === `${size}x${size}`),
    ) && m.icons?.some((i) => i.purpose === "maskable"),
  );
  for (const [path, size] of [
    ["/icons/icon-192.png", 192],
    ["/icons/icon-512.png", 512],
    ["/icons/maskable-512.png", 512],
    ["/icons/apple-touch-icon.png", 180],
  ]) {
    const bytes = Buffer.from(await (await get(path)).arrayBuffer());
    check(
      `${path} PNG dimensions`,
      bytes.length > 24 &&
        bytes
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) &&
        bytes.readUInt32BE(16) === size &&
        bytes.readUInt32BE(20) === size,
    );
  }
  const worker = await get("/sw.js"),
    sw = await worker.text();
  check(
    "versioned JavaScript service worker",
    /javascript/.test(worker.headers.get("content-type") ?? "") &&
      !sw.includes("__BUILD_ID__") &&
      !sw.includes("BUILD_ASSETS") &&
      sw.includes("my-money-shell-"),
  );
  check(
    "worker revalidates",
    /no-cache|no-store/.test(worker.headers.get("cache-control") ?? ""),
  );
  const assets = [
    ...html.matchAll(/(?:src|href)="(\/assets\/[^"?]+\.(?:js|css))"/g),
  ].map((m) => m[1]);
  check(
    "built JS and CSS referenced",
    assets.some((a) => a.endsWith(".js")) &&
      assets.some((a) => a.endsWith(".css")),
  );
  for (const asset of assets) {
    const r = await get(asset);
    check(
      "compiled asset available with correct MIME",
      asset.endsWith(".js")
        ? /javascript/.test(r.headers.get("content-type") ?? "")
        : /text\/css/.test(r.headers.get("content-type") ?? ""),
    );
  }
  console.log(
    "This checks public hosting only. It does not verify Supabase login, financial writes, or an iPhone.",
  );
} catch {
  console.error(
    "FAIL: Could not verify a required public deployment resource. Check the HTTPS origin and hosting configuration.",
  );
  failed = true;
}
process.exitCode = failed ? 1 : 0;
