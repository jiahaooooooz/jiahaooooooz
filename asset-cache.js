"use strict";

// GitHub Pages revalidates files after ten minutes. Only reuse immutable
// artwork and font URLs within this portfolio. HTML and code stay network-led.
const scope = self.registration.scope;
const cacheName = "portfolio-assets:" + scope;

// Only immutable assets are intercepted, so an older tab can safely switch
// workers without reloading or keeping the old favicon handler alive.
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
  event.waitUntil(removeRetiredIcons().catch(() => {}));
});

async function removeRetiredIcons() {
  if (!await caches.has(cacheName)) return;
  const cache = await caches.open(cacheName);
  const retired = ["assets/favicon-10.png", "assets/favicon-colors.svg"];
  await Promise.all(retired.map(path => cache.delete(scope + path, { ignoreSearch: true })));
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET" || req.cache !== "default" || req.headers.has("range") ||
      !req.url.startsWith(scope + "assets/")) return;
  const path = req.url.slice(scope.length);
  // Older pages used a dot at a versioned URL. Let that alias revalidate
  // instead of returning the retired artwork from Cache Storage.
  if (path.startsWith("assets/favicon-")) return;
  if (!/\.(?:png|webp|avif|jpg|svg)\?v=[a-f0-9]{8}$/.test(path) &&
      !/^assets\/work-fonts\/[-.\w]+\.[a-f0-9]{16}\.\d+\.woff2$/.test(path)) return;
  event.respondWith(readAsset(event));
});

async function readAsset(event) {
  const req = event.request;
  const cache = await caches.open(cacheName).catch(() => null);
  if (!cache) return fetch(req);
  const hit = await cache.match(req).catch(() => null);
  if (hit) return hit;
  const response = await fetch(req);
  if (response.status === 200 && !response.redirected &&
      /^(image\/|font\/woff2)/i.test(response.headers.get("content-type"))) {
    // Never delay decoding for a cache write or fail the request on quota errors.
    event.waitUntil(cache.put(req, response.clone()).catch(() => {}));
  }
  return response;
}
