// New shell waits until all existing clients close. Never force activation during entry.
const CACHE = "my-money-shell-__BUILD_ID__";
const SHELL = [
  /* BUILD_ASSETS */ "./",
  "index.html",
  "manifest.webmanifest",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "icons/apple-touch-icon.png",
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
  // Paths are relative to where the app is served (domain root or a folder).
  const base = new URL("./", self.location).pathname;
  if (!u.pathname.startsWith(base)) return;
  const path = u.pathname.slice(base.length) || "./";
  const asset = /^assets\/[a-zA-Z0-9_-]+\.(js|css)$/.test(path);
  if (!SHELL.includes(path) && !asset && r.mode !== "navigate") return;
  if (r.mode === "navigate") {
    if (path !== "./") return;
    event.respondWith(fetch(r).catch(() => caches.match("index.html")));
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
