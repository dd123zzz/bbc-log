const scope = self.registration.scope;
const cachePrefix = `bbc-log-shell:${scope}:`;
const cacheName = `${cachePrefix}${BUILD_ID}`;
const indexUrl = new URL('index.html', scope).href;
const shellUrls = new Set(APP_SHELL.map((path) => new URL(path, scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) =>
        cache.addAll([...shellUrls].map((url) => new Request(url, { cache: 'reload' }))),
      ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(cachePrefix) && key !== cacheName)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(cacheName);
        return (await cache.match(indexUrl)) ?? Response.error();
      }),
    );
  } else if (shellUrls.has(request.url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(cacheName);
        // The precache request and module/style requests can differ under a Vary header.
        return (await cache.match(request.url, { ignoreVary: true })) ?? fetch(request);
      })(),
    );
  }
});
