// New shell waits until all existing clients close. Never force activation during entry.
const CACHE = "my-money-shell-__BUILD_ID__";
const SHELL = [
  /* BUILD_ASSETS */ "/",
  "/index.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/maskable-512.png",
  "/icons/apple-touch-icon.png",
];
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("my-money-shell-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      ),
  ),
);
self.addEventListener("fetch", (event) => {
  const r = event.request,
    u = new URL(r.url);
  // Only exact public shell and Vite fingerprinted assets. No auth, RPC, API or user responses.
  if (
    r.method !== "GET" ||
    u.origin !== self.location.origin ||
    u.search ||
    r.headers.has("authorization")
  )
    return;
  const asset = /^\/assets\/[a-zA-Z0-9_-]+\.(js|css)$/.test(u.pathname);
  if (!SHELL.includes(u.pathname) && !asset && r.mode !== "navigate") return;
  if (r.mode === "navigate") {
    if (u.pathname !== "/") return;
    event.respondWith(fetch(r).catch(() => caches.match("/index.html")));
    return;
  }
  event.respondWith(
    caches.match(r).then(
      (cached) =>
        cached ||
        fetch(r).then((response) => {
          if (response.ok && response.type === "basic") {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE).then((c) => c.put(r, copy)));
          }
          return response;
        }),
    ),
  );
});
