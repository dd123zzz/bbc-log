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
        // The fetch keeps running after a timeout so a late, ok response still refreshes the cache.
        const network = fetch(request).then((response) => {
          if (response.ok && (request.url === scope || request.url === indexUrl)) {
            const stored = cache.put(indexUrl, response.clone()).catch(() => {});
            if (typeof event.waitUntil === 'function') event.waitUntil(stored);
          }
          return response;
        });
        let timer;
        const timeout = new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), NAVIGATION_TIMEOUT_MS);
        });
        try {
          return (await Promise.race([network, timeout])) ?? (await cachedIndex());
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
