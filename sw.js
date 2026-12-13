/* Campus SOS — offline shell.
 *
 * Rules this worker follows:
 *  - Only first-party, non-personal files are precached: the page, its CSS/JS,
 *    the generated campus list, the emergency number data and the icons.
 *  - Live API responses (Overpass, Nominatim, Open-Meteo) are never cached, so a
 *    stale answer can never be shown as if it were current.
 *  - Map tiles are third-party and are never intercepted or cached.
 *  - GPS coordinates, landmarks and user reports are never stored here; they only
 *    ever live in the page's memory or in the user's clipboard.
 *  - Every release gets a new cache name; old Campus SOS caches are deleted on
 *    activate so a phone never accumulates versions.
 */

const VERSION = "2026-11-18.24";
const STATIC_CACHE = `campussos-static-${VERSION}`;
const META_CACHE = "campussos-meta";
const META_KEY = new URL("./__campus-sos-cache", self.location).href;
const OFFLINE_URL = new URL("./offline.html", self.location).href;

const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./offline.html",
  "./emergency.html",
  "./emergency.js",
  "./offline.js",
  "./manifest.webmanifest",
  "./styles.css",
  "./app.js",
  "./support.html",
  "./support.js",
  "./options.html",
  "./options.js",
  "./report.html",
  "./report.js",
  "./lib/a11y.js",
  "./lib/location-core.js",
  "./lib/nearby-core.js",
  "./lib/campus-profile.js",
  "./data/colleges.js",
  "./data/universities.js",
  "./data/seed.json",
  "./data/manual.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      // Install is atomic: never replace a working offline copy with a partial one.
      try {
        await cache.addAll(PRECACHE_URLS.map(url => new Request(url, { cache: "reload" })));
      } catch (error) {
        await caches.delete(STATIC_CACHE);
        throw error;
      }
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, META_CACHE]);
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith("campussos-") && !keep.has(key))
          .map((key) => caches.delete(key))
      );
      const meta = await caches.open(META_CACHE);
      await meta.put(META_KEY, new Response(JSON.stringify({ version: VERSION, cachedAt: Date.now() }), {
        headers: { "Content-Type": "application/json" },
      }));
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

// Network first, so a new deploy is picked up on the next load; the cached copy
// (or the offline page) answers when the network is gone or too slow.
async function handleNavigation(request) {
  const cache = await caches.open(STATIC_CACHE);
  const pageUrl = new URL(request.url);
  pageUrl.search = "";
  pageUrl.hash = "";
  if (pageUrl.pathname.endsWith("/")) pageUrl.pathname += "index.html";
  try {
    // no-store: the browser's HTTP cache must not serve an old page after a
    // deploy. The Cache API (offline copy below) is the only stored copy.
    const response = await Promise.race([
      fetch(request, { cache: "no-store" }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 5000)),
    ]);
    if (!response || !response.ok) throw new Error("Navigation unavailable");
    await cache.put(pageUrl.href, response.clone());
    return response;
  } catch (_) {
    return (
      (await cache.match(pageUrl.href)) ||
      (await cache.match(request)) ||
      (await caches.match(OFFLINE_URL)) ||
      new Response("<h1>You're offline</h1><p>Call <a href=\"tel:112\">112</a> for emergencies.</p>", {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      })
    );
  }
}

// Same-origin static assets: network first with a short deadline, cached copy as
// the fallback. Editing a file during development shows up on the next load
// instead of being masked by a stale cache entry.
function handleAsset(event) {
  const request = event.request;
  event.respondWith(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      try {
        const response = await Promise.race([
          fetch(request, { cache: "no-store" }),
          new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 3000)),
        ]);
        if (response && response.ok) {
          await cache.put(request, response.clone());
          return response;
        }
        throw new Error("bad response");
      } catch (_) {
        const cached = await cache.match(request);
        if (cached) return cached;
        return new Response("", { status: 504, statusText: "Offline" });
      }
    })()
  );
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Third-party requests (fonts, Leaflet CDN, Overpass, Nominatim, Open-Meteo,
  // OSM tiles) are left alone: no caching, no interception.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("__campus-sos") !== -1) return;

  // Only known public files belong in the offline cache, never arbitrary requests.
  const known = new Set(PRECACHE_URLS.map(path => new URL(path, self.location).pathname));
  if (!known.has(url.pathname) || url.search) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  handleAsset(event);
});
