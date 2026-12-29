const CACHE = 'dineflow-shell-v2';
const SHELL = '/';

async function cacheAsset(cache, path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not cache offline app asset ${path}: ${response.status}`);
  const key = new URL(path, self.location.origin);
  await cache.put(key, response.clone());
  if (path.endsWith('.css')) {
    const css = await response.text();
    const dependencies = [...css.matchAll(/url\(["']?(\/assets\/[^)"']+)/g)].map((match) => match[1]);
    await Promise.all(dependencies.map((dependency) => cacheAsset(cache, dependency)));
  }
}

async function cacheShell(cache) {
  let response;
  try {
    response = await fetch(SHELL);
  } catch {
    throw new Error('Could not cache the offline app shell');
  }
  if (!response.ok) throw new Error(`Could not cache the offline app shell: ${response.status}`);
  await cache.put(new URL(SHELL, self.location.origin), response.clone());
  const html = await response.text();
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  await Promise.all(assets.map((asset) => cacheAsset(cache, asset)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cacheShell(cache);
      const assets = ['/portal.webmanifest', '/website.webmanifest', '/pwa-192.png', '/pwa-512.png'];
      await Promise.all(assets.map((path) => cacheAsset(cache, path)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key.startsWith('dineflow-shell-') && key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const cacheKey = `${url.origin}${url.pathname}`;
        try {
          const response = await fetch(request);
          if (response.ok && response.type === 'basic') await cache.put(cacheKey, response.clone());
          return response;
        } catch {
          const cachedPage = await cache.match(cacheKey);
          if (cachedPage) return cachedPage;
          const cachedShell = await cache.match(new URL(SHELL, self.location.origin));
          if (cachedShell) return cachedShell;
          return Response.error();
        }
      })(),
    );
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith('/assets/') ||
    /^\/(?:favicon\.svg|icons\.svg|pwa-\d+\.png|portal\.webmanifest|website\.webmanifest)$/.test(url.pathname);
  if (!isStaticAsset) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })(),
  );
});
