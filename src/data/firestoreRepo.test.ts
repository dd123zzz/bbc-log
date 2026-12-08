import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { arrayRemove, arrayUnion, deleteField, increment, serverTime } from '../lib/writes/ops.ts';

const { sdk, batch, unsubscribe } = vi.hoisted(() => {
  const unsubscribe = vi.fn();
  const batch = { set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn() };
  const sdk = {
    doc: vi.fn((_db, path) => `doc:${path}`),
    collection: vi.fn((_db, path) => `collection:${path}`),
    documentId: vi.fn(() => 'documentId'),
    where: vi.fn((...args: unknown[]) => args),
    query: vi.fn((...args: unknown[]) => args),
    writeBatch: vi.fn(() => batch),
    increment: vi.fn((by: number) => ({ sdk: 'increment', by })),
    arrayUnion: vi.fn((...items: unknown[]) => ({ sdk: 'union', items })),
    arrayRemove: vi.fn((...items: unknown[]) => ({ sdk: 'remove', items })),
    deleteField: vi.fn(() => ({ sdk: 'delete' })),
    serverTimestamp: vi.fn(() => ({ sdk: 'timestamp' })),
    onSnapshot: vi.fn<
      (
        ref: unknown,
        opts: unknown,
        next: (snapshot: unknown) => void,
        error?: (cause: Error) => void,
      ) => typeof unsubscribe
    >(() => unsubscribe),
    getDocsFromCache: vi.fn(),
    getDocs: vi.fn(),
    getDocsFromServer: vi.fn(),
  };
  return { sdk, batch, unsubscribe };
});
vi.mock('firebase/firestore', () => sdk);

const { createFirestoreRepo } = await import('./firestoreRepo.ts');
const db = {} as Parameters<typeof createFirestoreRepo>[0];
const path = 'users/me';

beforeEach(() => {
  vi.clearAllMocks();
  batch.commit.mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

it('translates one batch of sets, dotted updates, deletes, and nested transforms', async () => {
  await createFirestoreRepo(db).commit([
    { kind: 'set', path, data: { prefs: { savedAt: serverTime(), count: increment(2) } } },
    {
      kind: 'set',
      path,
      merge: true,
      data: { prefs: { obsolete: deleteField(), names: arrayUnion('A', 'B') } },
    },
    { kind: 'set', path, merge: false, data: { v: 1 } },
    {
      kind: 'update',
      path,
      fields: {
        'prefs.count': increment(-3),
        'prefs.names': arrayRemove('C'),
        'prefs.remove': deleteField(),
      },
    },
    { kind: 'delete', path },
  ]);
  expect(sdk.writeBatch).toHaveBeenCalledExactlyOnceWith(db);
  expect(sdk.doc).toHaveBeenCalledWith(db, path);
  expect(sdk.increment.mock.calls).toEqual([[2], [-3]]);
  expect(sdk.arrayUnion).toHaveBeenCalledExactlyOnceWith('A', 'B');
  expect(sdk.arrayRemove).toHaveBeenCalledExactlyOnceWith('C');
  expect(sdk.deleteField).toHaveBeenCalledTimes(2);
  expect(sdk.serverTimestamp).toHaveBeenCalledExactlyOnceWith();
  expect(batch.set.mock.calls).toEqual([
    [
      'doc:users/me',
      { prefs: { savedAt: { sdk: 'timestamp' }, count: { sdk: 'increment', by: 2 } } },
    ],
    [
      'doc:users/me',
      { prefs: { obsolete: { sdk: 'delete' }, names: { sdk: 'union', items: ['A', 'B'] } } },
      { merge: true },
    ],
    ['doc:users/me', { v: 1 }, { merge: false }],
  ]);
  expect(batch.update).toHaveBeenCalledExactlyOnceWith('doc:users/me', {
    'prefs.count': { sdk: 'increment', by: -3 },
    'prefs.names': { sdk: 'remove', items: ['C'] },
    'prefs.remove': { sdk: 'delete' },
  });
  expect(batch.delete).toHaveBeenCalledExactlyOnceWith('doc:users/me');
  expect(batch.commit).toHaveBeenCalledExactlyOnceWith();
});

it('rejects an oversized batch before calling the SDK and leaves invalid batches uncommitted', async () => {
  const repo = createFirestoreRepo(db);
  await expect(
    repo.commit(Array.from({ length: 501 }, () => ({ kind: 'delete', path }))),
  ).rejects.toThrow('500');
  expect(sdk.writeBatch).not.toHaveBeenCalled();
  const failure = new Error('Invalid Firestore field');
  batch.update.mockImplementationOnce(() => {
    throw failure;
  });
  await expect(repo.commit([{ kind: 'update', path, fields: { v: 1 } }])).rejects.toBe(failure);
  expect(batch.commit).not.toHaveBeenCalled();
});

it('resolves before the server responds and sends a later rejection to current listeners', async () => {
  let reject!: (error: Error) => void;
  batch.commit.mockReturnValueOnce(
    new Promise<void>((_resolve, fail) => {
      reject = fail;
    }),
  );
  const repo = createFirestoreRepo(db);
  const listener = vi.fn();
  const detached = vi.fn();
  const stop = repo.onWriteError!(detached);
  repo.onWriteError!(listener);
  await repo.commit([{ kind: 'delete', path }]);
  expect(listener).not.toHaveBeenCalled();
  stop();
  const error = new Error('Permission denied');
  reject(error);
  await Promise.resolve();
  expect(listener).toHaveBeenCalledExactlyOnceWith(error);
  expect(detached).not.toHaveBeenCalled();
});

it('waits for the server and rejects with its error when awaitServer is set', async () => {
  let accept!: () => void;
  batch.commit.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      accept = resolve;
    }),
  );
  const repo = createFirestoreRepo(db);
  const onWriteError = vi.fn();
  repo.onWriteError!(onWriteError);
  let settled = false;
  const done = repo.commit([{ kind: 'delete', path }], { awaitServer: true }).then(() => {
    settled = true;
  });
  await Promise.resolve();
  await Promise.resolve();
  expect(settled).toBe(false);
  accept();
  await done;
  expect(settled).toBe(true);

  const denied = new Error('Permission denied');
  batch.commit.mockRejectedValueOnce(denied);
  await expect(repo.commit([{ kind: 'delete', path }], { awaitServer: true })).rejects.toBe(denied);
  expect(onWriteError).not.toHaveBeenCalled();
});

it('rejects ifAbsent combined with awaitServer before touching the SDK', async () => {
  const options = { ifAbsent: 'orders/plan', awaitServer: true } as never;
  await expect(
    createFirestoreRepo(db).commit([{ kind: 'delete', path: 'orders/plan' }], options),
  ).rejects.toThrow('cannot be used together');
  expect(sdk.writeBatch).not.toHaveBeenCalled();
  expect(sdk.getDocsFromCache).not.toHaveBeenCalled();
});

it('holds the planned-order lock until the batch is queued in the shared cache', async () => {
  let lock = Promise.resolve();
  vi.stubGlobal('navigator', {
    locks: {
      request: vi.fn((_name: string, save: () => Promise<void>) => {
        const result = lock.then(save);
        lock = result.catch(() => {});
        return result;
      }),
    },
  });
  let cached = false;
  sdk.getDocsFromCache.mockImplementation(() => Promise.resolve({ empty: !cached }));
  let rejectFromServer!: (error: Error) => void;
  batch.commit.mockReturnValueOnce(
    new Promise<void>((_resolve, reject) => {
      rejectFromServer = reject;
    }),
  );
  const repo = createFirestoreRepo(db);
  const onWriteError = vi.fn();
  repo.onWriteError?.(onWriteError);
  const plannedPath = 'orders/plan';
  const options = { ifAbsent: plannedPath };
  const first = repo.commit(
    [{ kind: 'set', path: plannedPath, data: { title: 'First' } }],
    options,
  );
  const second = expect(
    createFirestoreRepo(db).commit(
      [{ kind: 'set', path: plannedPath, data: { title: 'Second' } }],
      options,
    ),
  ).rejects.toThrow('This plan was already saved.');
  await vi.waitFor(() => expect(batch.commit).toHaveBeenCalledTimes(1));
  expect(sdk.getDocsFromCache).toHaveBeenCalledExactlyOnceWith([
    'collection:orders',
    ['documentId', '==', 'plan'],
  ]);
  const update = sdk.onSnapshot.mock.calls[0][2];
  update({ exists: () => false, metadata: { hasPendingWrites: false } });
  cached = true;
  update({ exists: () => true, metadata: { hasPendingWrites: true } });

  await first;
  await second;
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(batch.commit).toHaveBeenCalledTimes(1);
  const denied = new Error('Permission denied');
  rejectFromServer(denied);
  await Promise.resolve();
  expect(onWriteError).toHaveBeenCalledExactlyOnceWith(denied);
});

it('lets a plan be retried after a queue failure and propagates cache access failures', async () => {
  const repo = createFirestoreRepo(db);
  const plannedPath = 'orders/plan';
  const options = { ifAbsent: plannedPath };
  const ops = [{ kind: 'set', path: plannedPath, data: { title: 'Plan' } }] as const;
  const cacheError = Object.assign(new Error('Failed to get document from cache.'), {
    code: 'unavailable',
  });
  // Any cache failure propagates, whatever its message. An uncached doc is an empty result instead.
  sdk.getDocsFromCache.mockRejectedValueOnce(cacheError);
  await expect(repo.commit([...ops], options)).rejects.toBe(cacheError);
  expect(batch.commit).not.toHaveBeenCalled();

  const denied = new Error('Permission denied');
  sdk.getDocsFromCache.mockResolvedValueOnce({ empty: true });
  batch.commit.mockRejectedValueOnce(denied);
  await expect(repo.commit([...ops], options)).rejects.toBe(denied);

  sdk.getDocsFromCache.mockResolvedValueOnce({ empty: true });
  await expect(repo.commit([...ops], options)).resolves.toBeUndefined();
  expect(batch.commit).toHaveBeenCalledTimes(2);

  sdk.getDocsFromCache.mockResolvedValueOnce({ empty: false });
  await expect(repo.commit([...ops], options)).rejects.toThrow('This plan was already saved.');
  expect(batch.commit).toHaveBeenCalledTimes(2);
});

it('translates collection constraints and forwards document and collection cache metadata', () => {
  const repo = createFirestoreRepo(db);
  const docChanged = vi.fn();
  const collChanged = vi.fn();
  const failed = vi.fn();
  expect(repo.subscribeDoc(path, docChanged, failed)).toBe(unsubscribe);
  expect(
    repo.subscribeCollection('orders', collChanged, {
      where: [
        ['ownerUid', '==', 'me'],
        ['__id', '>=', 'a'],
        ['viewerUids', 'array-contains', 'uid-me'],
      ],
    }),
  ).toBe(unsubscribe);
  expect(sdk.collection).toHaveBeenCalledExactlyOnceWith(db, 'orders');
  expect(sdk.documentId).toHaveBeenCalledExactlyOnceWith();
  const clauses = [
    ['ownerUid', '==', 'me'],
    ['documentId', '>=', 'a'],
    ['viewerUids', 'array-contains', 'uid-me'],
  ];
  expect(sdk.where.mock.calls).toEqual(clauses);
  expect(sdk.query).toHaveBeenCalledExactlyOnceWith('collection:orders', ...clauses);
  expect(sdk.onSnapshot.mock.calls.map((call) => call.slice(0, 2))).toEqual([
    ['doc:users/me', { includeMetadataChanges: true }],
    [['collection:orders', ...clauses], { includeMetadataChanges: true }],
  ]);
  const [first, second] = sdk.onSnapshot.mock.calls;
  first[2]({ data: () => ({ v: 1 }), metadata: { fromCache: true } });
  first[2]({ data: () => undefined, metadata: { fromCache: false } });
  expect(docChanged.mock.calls).toEqual([
    [{ v: 1 }, { fromCache: true }],
    [null, { fromCache: false }],
  ]);
  const error = new Error('Denied');
  first[3]?.(error);
  expect(failed).toHaveBeenCalledExactlyOnceWith(error);
  second[2]({ docs: [{ id: 'a', data: () => ({ v: 1 }) }], metadata: { fromCache: false } });
  expect(collChanged).toHaveBeenCalledExactlyOnceWith({ a: { v: 1 } }, { fromCache: false });
});

it('uses the server result and rejects an offline fallback that only has cached data', async () => {
  const repo = createFirestoreRepo(db);
  sdk.getDocsFromServer.mockResolvedValueOnce({
    docs: [{ id: 'bag', data: () => ({ v: 1 }) }],
    metadata: { fromCache: false },
  });
  await expect(repo.getCollection('users/me/bags')).resolves.toEqual({ bag: { v: 1 } });
  expect(sdk.getDocs).not.toHaveBeenCalled();
  sdk.getDocsFromServer.mockRejectedValueOnce({ code: 'unavailable' });
  sdk.getDocs.mockResolvedValueOnce({ docs: [], metadata: { fromCache: true } });
  await expect(repo.getCollection('users/me/bags')).rejects.toThrow('Connect to the internet');
  expect(sdk.getDocs).toHaveBeenCalledExactlyOnceWith(['collection:users/me/bags']);
});
