/*
 * Opens the till with no internet. Every file of one version is saved
 * together, and a newer version waits until the till says it is a good time
 * (never in the middle of an order). VERSION and FILES are filled in by the build.
 */
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `dineflow-till-${VERSION}`;
const PHOTOS = 'dineflow-till-photos';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const old = (await caches.keys()).filter((k) => k.startsWith('dineflow-till-') && k !== CACHE && k !== PHOTOS);
      await Promise.all(old.map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'version') event.ports[0].postMessage(VERSION);
  if (event.data === 'start') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/till/')) return;
  if (url.pathname.startsWith('/till/photo/')) {
    event.respondWith(
      caches.open(PHOTOS).then(async (c) => (await c.match(url.pathname)) ?? new Response(null, { status: 404 })),
    );
    return;
  }
  const key = request.mode === 'navigate' && url.pathname !== '/till/display.html' ? '/till/' : url.pathname;
  event.respondWith(caches.open(CACHE).then(async (c) => (await c.match(key)) ?? fetch(request)));
});
