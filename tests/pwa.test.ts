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
