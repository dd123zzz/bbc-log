const NAVIGATION_TIMEOUT_MS = 3500;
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
      (async () => {
        const cache = await caches.open(cacheName);
        const cachedIndex = async () => (await cache.match(indexUrl)) ?? Response.error();
        // A slow network must not leave the installed app blank: race it against a timeout.
        // Navigation responses are never written to the cache; the install precache is the
        // source of truth so the cached index always matches the cached hashed assets.
        const network = fetch(request);
        let timer;
        const timeout = new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), NAVIGATION_TIMEOUT_MS);
        });
        try {
          const first = await Promise.race([network, timeout]);
          if (first) return first;
          // Timed out: prefer the cached shell, but wait for the network if it was evicted.
          return (await cache.match(indexUrl)) ?? (await network);
        } catch {
          return cachedIndex();
        } finally {
          clearTimeout(timer);
        }
      })(),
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
