// Folio Studio browser build: keeps the app itself available offline. It caches only this
// site's own files (the app shell, fonts, OCR data); requests to any other site, including the
// scholarly APIs, pass straight through and are never stored here.
const CACHE = 'folio-studio-app-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })()
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = (await cache.match(request)) || (await cache.match('./'));
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req));
  } else if (url.pathname.includes('/assets/') || url.pathname.includes('/fonts/') || url.pathname.includes('/ocr/') || url.pathname.includes('/icons/')) {
    // Built assets carry a content hash in their names, so a cached copy is never stale.
    event.respondWith(cacheFirst(req));
  }
});
