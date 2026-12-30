/* Lightweight Service Worker for PWA installability & fast repeat loads.
 * - Never caches Supabase API/auth traffic or cross-origin requests.
 * - Network-first for HTML navigations so deployments show up immediately.
 * - Stale-while-revalidate for same-origin static JS/CSS/icons/manifest.
 */

const CACHE_NAME = "expense-tracker-shell-v13";
const PRECACHE_URLS = [
  "/",
  "/index.html",
  "/styles.css",
  "/manifest.webmanifest",
  "/supabase-client.js",
  "/common.js",
  "/app.js",
  "/analytics.js",
  "/views/home.js",
  "/views/activity.js",
  "/views/stats.js",
  "/views/wallet.js",
  "/views/joint.js",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Only handle same-origin requests; never touch Supabase or external CDNs
  if (url.origin !== self.location.origin) return;
  // Never intercept Vercel analytics or SW updates
  if (url.pathname.startsWith("/_vercel/") || url.pathname === "/sw.js") return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put("/index.html", copy));
          }
          return response;
        })
        .catch(() => caches.match("/index.html").then((cached) => cached || caches.match("/")))
    );
    return;
  }

  // Static assets: stale-while-revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
