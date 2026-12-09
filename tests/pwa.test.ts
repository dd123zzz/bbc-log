import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { build } from 'vite';
import { expect, it, vi } from 'vitest';

it('builds a Firebase-free demo app shell for the worker to precache', async () => {
  vi.stubEnv('VITE_DEMO', 'true');
  try {
    const result = await build({
      envFile: false,
      logLevel: 'error',
      build: { write: false },
    });
    if (!('output' in result)) throw new Error('Expected one app bundle.');
    const worker = result.output.find((file) => file.fileName === 'sw.js');
    if (worker?.type !== 'asset') throw new Error('Missing service worker.');
    const files = /^const APP_SHELL = (.+);$/m.exec(String(worker.source))?.[1];
    if (!files) throw new Error('Missing service worker precache file list.');
    const shell = new Set<string>(JSON.parse(files) as string[]);

    expect([...shell]).toEqual(
      expect.arrayContaining([
        'index.html',
        'manifest.webmanifest',
        'icon-192.png',
        'icon-512.png',
      ]),
    );
    expect([...shell].some((file) => file.endsWith('.css'))).toBe(true);
    for (const file of result.output) {
      if (file.type !== 'chunk') continue;
      if (file.isEntry) expect(shell.has(file.fileName)).toBe(true);
      if (!shell.has(file.fileName)) continue;
      expect(file.imports.every((name) => shell.has(name))).toBe(true);
      expect(
        Object.keys(file.modules).some((id) => /\/node_modules\/(?:@firebase|firebase)\//.test(id)),
      ).toBe(false);
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

it('builds with root-relative asset paths when BASE_PATH is "/"', async () => {
  vi.stubEnv('VITE_DEMO', 'true');
  vi.stubEnv('BASE_PATH', '/');
  try {
    const result = await build({
      envFile: false,
      logLevel: 'error',
      build: { write: false },
    });
    if (!('output' in result)) throw new Error('Expected one app bundle.');
    const html = result.output.find((file) => file.fileName === 'index.html');
    if (html?.type !== 'asset') throw new Error('Missing index.html.');
    const source = String(html.source);
    expect(source).not.toContain('/bbc-log/');
    expect(source).toMatch(/(?:src|href)="\/assets\/index-[^"]+\.js"/);
    expect(source).toContain('href="/manifest.webmanifest"');
  } finally {
    vi.unstubAllEnvs();
  }
});

it('serves cached shell files when offline requests have different Vary headers', async () => {
  const scope = 'https://example.test/bbc-log/';
  const entry = new URL('assets/index-hash.js', scope).href;
  const index = new URL('index.html', scope).href;
  const cacheMatch = vi.fn((url: string, options?: { ignoreVary?: boolean }) => {
    if (url === index) return new Response('<div id="root"></div>');
    if (url === entry && options?.ignoreVary) return new Response('app shell');
  });
  const network = vi.fn(async () => {
    throw new TypeError('Offline');
  });
  type FetchHandler = (event: {
    request: Pick<Request, 'method' | 'mode' | 'url'>;
    respondWith: (response: Promise<Response>) => void;
  }) => void;
  const handlers = new Map<string, FetchHandler>();
  const worker = readFileSync(new URL('../pwa/service-worker.js', import.meta.url), 'utf8');
  runInNewContext(
    `const BUILD_ID = 'test'; const APP_SHELL = ['index.html', 'assets/index-hash.js'];
${worker}`,
    {
      URL,
      Response,
      setTimeout,
      clearTimeout,
      self: {
        registration: { scope },
        addEventListener: (name: string, handler: FetchHandler) => handlers.set(name, handler),
      },
      caches: { open: async () => ({ match: cacheMatch }) },
      fetch: network,
    },
  );

  function request(url: string, mode: Request['mode']) {
    return new Promise<Response>((resolve) => {
      const handle = handlers.get('fetch');
      if (!handle) throw new Error('Missing fetch handler.');
      handle({ request: { url, mode, method: 'GET' }, respondWith: resolve });
    });
  }

  expect(await (await request(scope, 'navigate')).text()).toBe('<div id="root"></div>');
  expect(await (await request(entry, 'cors')).text()).toBe('app shell');
  expect(network).toHaveBeenCalledTimes(1);
});

type Handler = (event: {
  request?: Pick<Request, 'method' | 'mode' | 'url'>;
  respondWith?: (response: Promise<Response>) => void;
  waitUntil: (work: Promise<unknown>) => void;
}) => void;

const scope = 'https://example.test/bbc-log/';
const indexUrl = new URL('index.html', scope).href;
const prefix = `bbc-log-shell:${scope}:`;

function loadWorker(options: {
  stores?: Map<string, Map<string, Response>>;
  network?: () => Promise<Response>;
}) {
  const stores = options.stores ?? new Map<string, Map<string, Response>>();
  const claim = vi.fn(async () => {});
  const added: Request[][] = [];
  const handlers = new Map<string, Handler>();
  const network = vi.fn(options.network ?? (async () => new Response('network')));
  const put = vi.fn(async (url: string, response: Response) => {
    for (const store of stores.values()) store.set(url, response);
  });
  const open = vi.fn(async (name: string) => {
    const store = stores.get(name) ?? new Map<string, Response>();
    stores.set(name, store);
    return {
      match: async (url: string) => store.get(url)?.clone(),
      addAll: async (requests: Request[]) => void added.push(requests),
      put: (url: string, response: Response) => {
        store.set(url, response);
        return put(url, response);
      },
    };
  });
  const source = readFileSync(new URL('../pwa/service-worker.js', import.meta.url), 'utf8');
  runInNewContext(
    `const BUILD_ID = 'new'; const APP_SHELL = ['index.html', 'assets/app.js'];\n${source}`,
    {
      URL,
      Request,
      Response,
      setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
      clearTimeout: (id: Parameters<typeof clearTimeout>[0]) => clearTimeout(id),
      self: {
        registration: { scope },
        clients: { claim },
        addEventListener: (name: string, handler: Handler) => handlers.set(name, handler),
      },
      caches: {
        open,
        keys: async () => [...stores.keys()],
        delete: async (name: string) => stores.delete(name),
      },
      fetch: network,
    },
  );
  const waited: Promise<unknown>[] = [];
  function lifecycle(name: 'install' | 'activate') {
    handlers.get(name)?.({ waitUntil: (work) => void waited.push(work) });
    return Promise.all(waited);
  }
  function navigate(url = scope) {
    let response!: Promise<Response>;
    handlers.get('fetch')?.({
      request: { url, mode: 'navigate', method: 'GET' },
      respondWith: (value) => void (response = value),
      waitUntil: (work) => void waited.push(work),
    });
    return response;
  }
  return { stores, claim, added, network, put, lifecycle, navigate, waited };
}

it('precaches the app shell on install', async () => {
  const worker = loadWorker({});
  await worker.lifecycle('install');
  expect(worker.stores.has(`${prefix}new`)).toBe(true);
  expect(worker.added).toHaveLength(1);
  expect(worker.added[0].map((request) => request.url).sort()).toEqual(
    [indexUrl, new URL('assets/app.js', scope).href].sort(),
  );
  expect(worker.added[0].every((request) => request.cache === 'reload')).toBe(true);
});

it('deletes stale shell caches on activate and leaves other caches alone', async () => {
  const stores = new Map(
    [
      `${prefix}old`,
      `${prefix}new`,
      'other-app:cache',
      `bbc-log-shell:https://elsewhere.test/:old`,
    ].map((name) => [name, new Map<string, Response>()]),
  );
  const worker = loadWorker({ stores });
  await worker.lifecycle('activate');
  expect([...stores.keys()].sort()).toEqual(
    [`${prefix}new`, 'other-app:cache', `bbc-log-shell:https://elsewhere.test/:old`].sort(),
  );
  expect(worker.claim).toHaveBeenCalledOnce();
});

it('serves the cached index when the network is slower than the timeout', async () => {
  vi.useFakeTimers();
  try {
    const stores = new Map([[`${prefix}new`, new Map([[indexUrl, new Response('cached')]])]]);
    let resolveNetwork!: (response: Response) => void;
    const worker = loadWorker({
      stores,
      network: () => new Promise<Response>((resolve) => (resolveNetwork = resolve)),
    });
    const pending = worker.navigate();
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(3400);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(await (await pending).text()).toBe('cached');

    // A late network response must not touch the cache.
    resolveNetwork(new Response('fresh'));
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.put).not.toHaveBeenCalled();
    expect(await stores.get(`${prefix}new`)?.get(indexUrl)?.text()).toBe('cached');
    expect(worker.waited).toHaveLength(0);
  } finally {
    vi.useRealTimers();
  }
});

it('serves a fast network response without waiting for the timeout or caching it', async () => {
  vi.useFakeTimers();
  try {
    const stores = new Map([[`${prefix}new`, new Map([[indexUrl, new Response('cached')]])]]);
    const worker = loadWorker({ stores });
    expect(await (await worker.navigate()).text()).toBe('network');
    expect(worker.put).not.toHaveBeenCalled();
    expect(worker.waited).toHaveLength(0);
  } finally {
    vi.useRealTimers();
  }
});

it('falls back to the cached index when the network fails, and never caches responses', async () => {
  const stores = new Map([[`${prefix}new`, new Map([[indexUrl, new Response('cached')]])]]);
  const worker = loadWorker({
    stores,
    network: async () => {
      throw new TypeError('Offline');
    },
  });
  expect(await (await worker.navigate()).text()).toBe('cached');
  expect(worker.put).not.toHaveBeenCalled();
  const errorWorker = loadWorker({ network: async () => new Response('boom', { status: 500 }) });
  expect((await errorWorker.navigate()).status).toBe(500);
  expect(errorWorker.put).not.toHaveBeenCalled();
});

it('waits for the network when the timeout wins but the cached index is gone', async () => {
  vi.useFakeTimers();
  try {
    let resolveNetwork!: (response: Response) => void;
    const worker = loadWorker({
      network: () => new Promise<Response>((resolve) => (resolveNetwork = resolve)),
    });
    const pending = worker.navigate();
    await vi.advanceTimersByTimeAsync(4000);
    resolveNetwork(new Response('late network'));
    expect(await (await pending).text()).toBe('late network');
  } finally {
    vi.useRealTimers();
  }
});
