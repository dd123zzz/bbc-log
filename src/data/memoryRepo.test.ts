import { describe, expect, it, vi } from 'vitest';
import { createMemoryRepo, resetMemoryRepo } from './memoryRepo.ts';
import { BatchError } from '../lib/writes/apply.ts';
import { arrayRemove, arrayUnion, increment } from '../lib/writes/ops.ts';

function stubStorage(): Storage & { writes: number; data: Map<string, string> } {
  const data = new Map<string, string>();
  const s = {
    data,
    writes: 0,
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k: string) => data.get(k) ?? null,
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem(k: string, v: string) {
      s.writes++;
      data.set(k, v);
    },
  };
  return s as unknown as Storage & { writes: number; data: Map<string, string> };
}

const mkRepo = (storage = stubStorage()) => ({
  storage,
  repo: createMemoryRepo({ storage, now: () => '2026-01-01T00:00:00.000Z' }),
});

describe('memoryRepo atomic commit', () => {
  it('prevents a second tab from overwriting a planned order or writing its bag', async () => {
    const storage = stubStorage();
    const first = mkRepo(storage).repo;
    const second = mkRepo(storage).repo;
    const orderPath = 'orders/plan';
    const bagsPath = 'users/u1/bags';
    const savedOrder = vi.fn();
    second.subscribeDoc(orderPath, savedOrder);

    await first.commit(
      [
        { kind: 'set', path: orderPath, data: { title: 'First save' } },
        { kind: 'set', path: `${bagsPath}/first`, data: { grams: 100 } },
      ],
      { ifAbsent: orderPath },
    );
    await expect(
      second.commit(
        [
          { kind: 'set', path: orderPath, data: { title: 'Stale draft' } },
          { kind: 'set', path: `${bagsPath}/second`, data: { grams: 200 } },
        ],
        { ifAbsent: orderPath },
      ),
    ).rejects.toThrow('This plan was already saved.');

    expect(storage.writes).toBe(1);
    expect(await mkRepo(storage).repo.getCollection('orders')).toEqual({
      plan: { title: 'First save' },
    });
    expect(await second.getCollection(bagsPath)).toEqual({ first: { grams: 100 } });
    expect(savedOrder).toHaveBeenLastCalledWith({ title: 'First save' }, { fromCache: false });
  });

  it('applies and validates awaitServer commits the same as default ones', async () => {
    const { repo } = mkRepo();
    await repo.commit([{ kind: 'set', path: 'users/u1/bags/b1', data: { n: 1 } }], {
      awaitServer: true,
    });
    expect(await repo.getCollection('users/u1/bags')).toEqual({ b1: { n: 1 } });
    await expect(
      repo.commit([{ kind: 'update', path: 'users/u1/bags/b1', fields: { n: Number.NaN } }], {
        awaitServer: true,
      }),
    ).rejects.toBeInstanceOf(BatchError);
    expect(await repo.getCollection('users/u1/bags')).toEqual({ b1: { n: 1 } });
  });

  it('rejects ifAbsent combined with awaitServer and applies nothing', async () => {
    const { repo } = mkRepo();
    const options = { ifAbsent: 'orders/plan', awaitServer: true } as never;
    await expect(
      repo.commit([{ kind: 'set', path: 'orders/plan', data: { n: 1 } }], options),
    ).rejects.toThrow('cannot be used together');
    expect(await repo.getCollection('orders')).toEqual({});
  });

  it('a failed batch leaves data and storage untouched and notifies nobody', async () => {
    const { repo, storage } = mkRepo();
    await repo.commit([{ kind: 'set', path: 'users/u1/bags/b1', data: { n: 1 } }]);
    const stored = storage.data.get('bbc-log-demo');
    const writes = storage.writes;
    const cb = vi.fn();
    repo.subscribeCollection('users/u1/bags', cb);
    cb.mockClear();

    await expect(
      repo.commit([
        { kind: 'set', path: 'users/u1/bags/b2', data: { n: 2 } },
        { kind: 'update', path: 'users/u1/bags/b1', fields: { n: increment(1) } },
        { kind: 'update', path: 'users/u1/bags/nope', fields: { n: 1 } },
      ]),
    ).rejects.toBeInstanceOf(BatchError);

    expect(cb).not.toHaveBeenCalled();
    expect(storage.data.get('bbc-log-demo')).toBe(stored);
    expect(storage.writes).toBe(writes);
    expect(await repo.getCollection('users/u1/bags')).toEqual({ b1: { n: 1 } });
  });

  it('a successful batch applies all ops', async () => {
    const { repo } = mkRepo();
    await repo.commit([
      { kind: 'set', path: 'c/a', data: { n: 1 } },
      { kind: 'set', path: 'c/b', data: { n: 2 } },
      { kind: 'update', path: 'c/a', fields: { n: increment(10), l: arrayUnion('x') } },
    ]);
    expect(await repo.getCollection('c')).toEqual({ a: { n: 11, l: ['x'] }, b: { n: 2 } });
  });
});

describe('memoryRepo subscriptions', () => {
  it('notifies a collection subscriber once per batch even when 3 docs change', async () => {
    const { repo } = mkRepo();
    const cb = vi.fn();
    repo.subscribeCollection('c', cb);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb).toHaveBeenLastCalledWith({}, { fromCache: false });
    await repo.commit([
      { kind: 'set', path: 'c/1', data: { n: 1 } },
      { kind: 'set', path: 'c/2', data: { n: 2 } },
      { kind: 'set', path: 'c/3', data: { n: 3 } },
    ]);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(Object.keys(cb.mock.lastCall![0])).toEqual(['1', '2', '3']);
  });

  it('does not notify unaffected subscribers; doc subscribers fire once', async () => {
    const { repo } = mkRepo();
    const other = vi.fn();
    const sub = vi.fn();
    const docOther = vi.fn();
    const docHit = vi.fn();
    repo.subscribeCollection('other', other);
    repo.subscribeCollection('c', sub);
    repo.subscribeDoc('other/x', docOther);
    repo.subscribeDoc('c/1', docHit);
    for (const f of [other, sub, docOther, docHit]) f.mockClear();
    await repo.commit([
      { kind: 'set', path: 'c/1', data: { n: 1 } },
      { kind: 'update', path: 'c/1', fields: { n: increment(1) } },
    ]);
    expect(other).not.toHaveBeenCalled();
    expect(docOther).not.toHaveBeenCalled();
    expect(sub).toHaveBeenCalledTimes(1);
    expect(docHit).toHaveBeenCalledTimes(1);
    expect(docHit).toHaveBeenLastCalledWith({ n: 2 }, { fromCache: false });
  });

  it('collections return only direct children; unsubscribe stops callbacks', async () => {
    const { repo } = mkRepo();
    const cb = vi.fn();
    const off = repo.subscribeCollection('users/u1/bags', cb);
    await repo.commit([
      { kind: 'set', path: 'users/u1/bags/b1', data: { a: 1 } },
      { kind: 'set', path: 'users/u1/bags/b1/portions/p1', data: { a: 2 } },
    ]);
    expect(cb.mock.lastCall![0]).toEqual({ b1: { a: 1 } });
    off();
    cb.mockClear();
    await repo.commit([{ kind: 'set', path: 'users/u1/bags/b2', data: {} }]);
    expect(cb).not.toHaveBeenCalled();
  });

  it('returns deep clones', async () => {
    const { repo } = mkRepo();
    await repo.commit([{ kind: 'set', path: 'c/1', data: { m: { n: 1 } } }]);
    const got = await repo.getCollection<{ m: { n: number } }>('c');
    got['1'].m.n = 99;
    expect((await repo.getCollection<{ m: { n: number } }>('c'))['1'].m.n).toBe(1);
  });

  it('reports invalid paths via onError', () => {
    const { repo } = mkRepo();
    const onError = vi.fn();
    repo.subscribeDoc('c', vi.fn(), onError);
    repo.subscribeCollection('c/1', vi.fn(), undefined, onError);
    expect(onError).toHaveBeenCalledTimes(2);
  });
});

describe('memoryRepo where filters', () => {
  it('supports ==, array-contains, and >=/<= on __id and fields', async () => {
    const { repo } = mkRepo();
    await repo.commit([
      {
        kind: 'set',
        path: 'c/2026-01',
        data: { kind: 'a', tags: ['x', { k: 1 }], n: 1, m: { d: 5 } },
      },
      { kind: 'set', path: 'c/2026-02', data: { kind: 'b', tags: ['y'], n: 5, m: { d: 9 } } },
      { kind: 'set', path: 'c/2026-03', data: { kind: 'a', tags: [], n: 10, m: { d: 1 } } },
    ]);
    const ids = async (where: Parameters<typeof repo.getCollection>[1]) =>
      Object.keys(await repo.getCollection('c', where)).sort();
    expect(await ids({ where: [['kind', '==', 'a']] })).toEqual(['2026-01', '2026-03']);
    expect(await ids({ where: [['tags', 'array-contains', 'y']] })).toEqual(['2026-02']);
    expect(await ids({ where: [['tags', 'array-contains', { k: 1 }]] })).toEqual(['2026-01']);
    expect(
      await ids({
        where: [
          ['__id', '>=', '2026-02'],
          ['__id', '<=', '2026-02'],
        ],
      }),
    ).toEqual(['2026-02']);
    expect(await ids({ where: [['__id', '>=', '2026-02']] })).toEqual(['2026-02', '2026-03']);
    expect(await ids({ where: [['n', '<=', 5]] })).toEqual(['2026-01', '2026-02']);
    expect(await ids({ where: [['m.d', '>=', 5]] })).toEqual(['2026-01', '2026-02']);
    expect(await ids({ where: [['__id', '==', '2026-03']] })).toEqual(['2026-03']);
    expect(await ids({ where: [['n', '>=', 'a']] })).toEqual([]);
  });

  it('filtered subscribers fire only for docs that match before or after', async () => {
    const { repo } = mkRepo();
    const cb = vi.fn();
    repo.subscribeCollection('c', cb, { where: [['kind', '==', 'a']] });
    cb.mockClear();
    await repo.commit([{ kind: 'set', path: 'c/1', data: { kind: 'b' } }]);
    expect(cb).not.toHaveBeenCalled();
    await repo.commit([{ kind: 'set', path: 'c/2', data: { kind: 'a' } }]);
    expect(cb).toHaveBeenCalledTimes(1);
    await repo.commit([{ kind: 'update', path: 'c/2', fields: { kind: 'b' } }]);
    expect(cb).toHaveBeenCalledTimes(2);
    expect(cb.mock.lastCall![0]).toEqual({});
  });
});

describe('memoryRepo persistence', () => {
  it('state survives re-creation from the same storage', async () => {
    const storage = stubStorage();
    const a = createMemoryRepo({ storage });
    await a.commit([
      { kind: 'set', path: 'c/1', data: { n: 1 } },
      { kind: 'set', path: 'c/1/sub/s', data: { n: 2 } },
    ]);
    const b = createMemoryRepo({ storage });
    expect(await b.getCollection('c')).toEqual({ '1': { n: 1 } });
    const cb = vi.fn();
    b.subscribeDoc('c/1/sub/s', cb);
    expect(cb).toHaveBeenCalledWith({ n: 2 }, { fromCache: false });
  });

  it('honors a custom storageKey, null storage, and reset', async () => {
    const storage = stubStorage();
    const r = createMemoryRepo({ storage, storageKey: 'k' });
    await r.commit([{ kind: 'set', path: 'c/1', data: {} }]);
    expect([...storage.data.keys()]).toEqual(['k']);
    resetMemoryRepo({ storage, storageKey: 'k' });
    expect(storage.data.size).toBe(0);
    const mem = createMemoryRepo({ storage: null });
    await mem.commit([{ kind: 'set', path: 'c/1', data: {} }]);
    expect(await mem.getCollection('c')).toEqual({ '1': {} });
  });

  it('ignores corrupt stored JSON', async () => {
    const storage = stubStorage();
    storage.setItem('bbc-log-demo', '{not json');
    expect(await createMemoryRepo({ storage }).getCollection('c')).toEqual({});
  });
});

describe('memoryRepo Firestore parity', () => {
  it('arrayRemove removes an entry after reloading from storage', async () => {
    const storage = stubStorage();
    const entry = { id: 'e1', n: 2, tags: ['a'] };
    const a = createMemoryRepo({ storage });
    await a.commit([{ kind: 'set', path: 'c/1', data: { l: [] } }]);
    await a.commit([{ kind: 'update', path: 'c/1', fields: { l: arrayUnion(entry) } }]);
    const b = createMemoryRepo({ storage });
    await b.commit([
      { kind: 'update', path: 'c/1', fields: { l: arrayRemove({ tags: ['a'], n: 2, id: 'e1' }) } },
    ]);
    expect(await b.getCollection('c')).toEqual({ '1': { l: [] } });
  });

  it('a throwing subscriber does not abort dispatch or reject commit', async () => {
    const { repo } = mkRepo();
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    let first = true;
    const bad = vi.fn(() => {
      if (!first) throw new Error('boom');
      first = false;
    });
    const good = vi.fn();
    repo.subscribeCollection('c', bad);
    repo.subscribeCollection('c', good);
    good.mockClear();
    await expect(
      repo.commit([{ kind: 'set', path: 'c/1', data: { n: 1 } }]),
    ).resolves.toBeUndefined();
    expect(good).toHaveBeenCalledTimes(1);
    expect(await repo.getCollection('c')).toEqual({ '1': { n: 1 } });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('storage write failure rejects the commit and leaves state unchanged', async () => {
    const storage = stubStorage();
    const repo = createMemoryRepo({ storage });
    await repo.commit([{ kind: 'set', path: 'c/1', data: { n: 1 } }]);
    const cb = vi.fn();
    repo.subscribeCollection('c', cb);
    cb.mockClear();
    storage.setItem = () => {
      throw new Error('quota');
    };
    await expect(repo.commit([{ kind: 'set', path: 'c/2', data: { n: 2 } }])).rejects.toThrow(
      'quota',
    );
    expect(await repo.getCollection('c')).toEqual({ '1': { n: 1 } });
    expect(cb).not.toHaveBeenCalled();
  });

  it('does not notify or persist when nothing changes', async () => {
    const { repo, storage } = mkRepo();
    await repo.commit([{ kind: 'set', path: 'c/1', data: { n: 1 } }]);
    const cb = vi.fn();
    const doc = vi.fn();
    repo.subscribeCollection('c', cb);
    repo.subscribeDoc('c/1', doc);
    cb.mockClear();
    doc.mockClear();
    const writes = storage.writes;
    await repo.commit([{ kind: 'delete', path: 'c/missing' }]);
    await repo.commit([{ kind: 'set', path: 'c/1', data: { n: 1 } }]);
    expect(cb).not.toHaveBeenCalled();
    expect(doc).not.toHaveBeenCalled();
    expect(storage.writes).toBe(writes);
  });
});
