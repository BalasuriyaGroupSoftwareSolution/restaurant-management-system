/*
 * Keeps the kiosk and waiter-phone pages working when the connection drops:
 * the page, its scripts and the last menu come from this device's cache.
 * Orders made while offline are queued by the page itself and sent once the
 * connection is back (see offline-outbox.ts). Registered only for /kiosk and
 * /waiter, so the rest of the site is not affected.
 */
const CACHE = 'df-ordering-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('df-ordering-') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function networkFirst(request, fallbackKey) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(fallbackKey ?? request, response.clone());
    return response;
  } catch (error) {
    const hit = await cache.match(fallbackKey ?? request);
    if (hit) return hit;
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    // The page itself: one copy per screen, without the link's token.
    event.respondWith(networkFirst(request, new Request(url.origin + url.pathname)));
    return;
  }
  const own = url.origin === self.location.origin;
  if (own && (url.pathname.startsWith('/assets/') || /\.(?:js|css|woff2?|svg|webp|png|jpg|ico)$/.test(url.pathname))) {
    event.respondWith(cacheFirst(request));
    return;
  }
  // The device's menu, its orders today and menu photos: fresh when online, the last copy when not.
  if (/\/ordering-device(?:\/orders)?$/.test(url.pathname) || url.pathname.includes('/menu-images/')) {
    event.respondWith(networkFirst(request));
  }
});
