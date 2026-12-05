import { applyOps, deepClone, stableKey, validatePath, BatchError } from '../lib/writes/apply.ts';
import type { Repo, SnapshotMeta, Unsubscribe, WhereClause, WriteOp } from './repo.ts';

type Doc = Record<string, unknown>;

export interface MemoryRepoOptions {
  storageKey?: string;
  /** Pass null to disable persistence. Defaults to globalThis.localStorage when available. */
  storage?: Storage | null;
  now?: () => string;
}

export const DEFAULT_STORAGE_KEY = 'bbc-log-demo';
const META: SnapshotMeta = { fromCache: false };

function defaultStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Removes persisted demo data (for tests and a future "reset demo" action). */
export function resetMemoryRepo(opts: Pick<MemoryRepoOptions, 'storageKey' | 'storage'> = {}) {
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  storage?.removeItem(opts.storageKey ?? DEFAULT_STORAGE_KEY);
}

function getField(doc: Doc, field: string, id: string): unknown {
  if (field === '__id') return id;
  let cur: unknown = doc;
  for (const p of field.split('.')) {
    if (typeof cur !== 'object' || cur === null || Array.isArray(cur)) return undefined;
    cur = (cur as Doc)[p];
  }
  return cur;
}

function matches(doc: Doc, id: string, where: WhereClause[] | undefined): boolean {
  return (where ?? []).every(([field, op, value]) => {
    const v = getField(doc, field, id);
    switch (op) {
      case '==':
        return v !== undefined && stableKey(v) === stableKey(value);
      case 'array-contains':
        return Array.isArray(v) && v.some((x) => stableKey(x) === stableKey(value));
      case '>=':
      case '<=':
        if (
          (typeof v === 'string' && typeof value === 'string') ||
          (typeof v === 'number' && typeof value === 'number')
        )
          return op === '>=' ? v >= value : v <= value;
        return false;
    }
  });
}

interface Sub {
  kind: 'doc' | 'collection';
  path: string;
  where?: WhereClause[];
  run: () => void;
}

function parentOf(path: string): string {
  return path.slice(0, path.lastIndexOf('/'));
}
function idOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function createMemoryRepo(opts: MemoryRepoOptions = {}): Repo {
  const storageKey = opts.storageKey ?? DEFAULT_STORAGE_KEY;
  const storage = opts.storage === undefined ? defaultStorage() : opts.storage;
  const now = opts.now ?? (() => new Date().toISOString());

  let store = new Map<string, Doc>();
  try {
    const raw = storage?.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Doc>;
      store = new Map(Object.entries(parsed));
    }
  } catch {
    store = new Map();
  }

  const subs = new Set<Sub>();
  const writeErrorListeners = new Set<(error: Error) => void>();

  function query(path: string, where?: WhereClause[]): Record<string, Doc> {
    const prefix = `${path}/`;
    const out: Record<string, Doc> = {};
    for (const [p, doc] of store) {
      if (!p.startsWith(prefix) || p.indexOf('/', prefix.length) !== -1) continue;
      const id = p.slice(prefix.length);
      if (matches(doc, id, where)) out[id] = deepClone(doc);
    }
    return out;
  }

  function persist(state: Map<string, Doc>) {
    storage?.setItem(storageKey, JSON.stringify(Object.fromEntries(state)));
  }

  /** Runs a subscriber; a throwing callback never aborts dispatch or rejects a commit. */
  function runSafe(sub: Sub) {
    try {
      sub.run();
    } catch (e) {
      console.error('Repo subscriber threw', e);
    }
  }

  function fail(e: unknown, onError?: (e: Error) => void) {
    onError?.(e instanceof Error ? e : new Error(String(e)));
  }

  return {
    async commit(ops: WriteOp[]): Promise<void> {
      const before = store;
      const next = applyOps(before, ops, now()); // throws BatchError, nothing applied
      const touched = new Set<string>();
      for (const p of new Set(ops.map((o) => o.path))) {
        const was = before.get(p);
        const is = next.get(p);
        if ((was === undefined ? '' : stableKey(was)) !== (is === undefined ? '' : stableKey(is)))
          touched.add(p);
      }
      if (touched.size === 0) return;
      persist(next); // may throw: reject the commit and keep current state
      store = next;
      for (const sub of [...subs]) {
        if (!subs.has(sub)) continue;
        let affected = false;
        for (const p of touched) {
          if (sub.kind === 'doc') {
            if (p === sub.path) affected = true;
          } else if (parentOf(p) === sub.path) {
            const id = idOf(p);
            const was = before.get(p);
            const is = next.get(p);
            if ((was && matches(was, id, sub.where)) || (is && matches(is, id, sub.where)))
              affected = true;
          }
          if (affected) break;
        }
        if (affected) runSafe(sub);
      }
    },

    onWriteError(callback) {
      writeErrorListeners.add(callback);
      return () => void writeErrorListeners.delete(callback);
    },

    subscribeDoc<T>(
      path: string,
      cb: (doc: T | null, meta: SnapshotMeta) => void,
      onError?: (e: Error) => void,
    ): Unsubscribe {
      try {
        validatePath(path, 'doc');
      } catch (e) {
        fail(e, onError);
        return () => {};
      }
      const sub: Sub = {
        kind: 'doc',
        path,
        run: () => {
          const d = store.get(path);
          cb(d ? (deepClone(d) as T) : null, META);
        },
      };
      subs.add(sub);
      runSafe(sub);
      return () => void subs.delete(sub);
    },

    subscribeCollection<T>(
      path: string,
      cb: (docs: Record<string, T>, meta: SnapshotMeta) => void,
      o?: { where?: WhereClause[] },
      onError?: (e: Error) => void,
    ): Unsubscribe {
      try {
        validatePath(path, 'collection');
      } catch (e) {
        fail(e, onError);
        return () => {};
      }
      const sub: Sub = {
        kind: 'collection',
        path,
        where: o?.where,
        run: () => cb(query(path, o?.where) as Record<string, T>, META),
      };
      subs.add(sub);
      runSafe(sub);
      return () => void subs.delete(sub);
    },

    async getCollection<T>(path: string, o?: { where?: WhereClause[] }) {
      validatePath(path, 'collection');
      return query(path, o?.where) as Record<string, T>;
    },
  };
}

export { BatchError };
