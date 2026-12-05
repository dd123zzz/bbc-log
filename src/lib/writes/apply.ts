import type { Sentinel, WriteOp } from '../../data/repo.ts';
import { isSentinel } from './ops.ts';

export class BatchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BatchError';
  }
}

export const MAX_BATCH_OPS = 500;

type Doc = Record<string, unknown>;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}

export function deepClone<T>(v: T): T {
  if (Array.isArray(v)) return v.map(deepClone) as T;
  if (isPlainObject(v)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v)) out[k] = deepClone(v[k]);
    return out as T;
  }
  return v;
}

/** JSON with recursively sorted keys, for deep equality. */
export function stableKey(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableKey).join(',')}]`;
  if (isPlainObject(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableKey(v[k])}`)
      .join(',')}}`;
  }
  return v === undefined ? 'undefined' : JSON.stringify(v);
}

export function validatePath(path: string, kind: 'doc' | 'collection'): string[] {
  const segs = path.split('/');
  if (segs.some((s) => s === '')) throw new BatchError(`Invalid path "${path}": empty segment`);
  const wantOdd = kind === 'collection';
  if (segs.length % 2 === (wantOdd ? 0 : 1))
    throw new BatchError(
      `Invalid path "${path}": a ${kind} path needs an ${wantOdd ? 'odd' : 'even'} number of segments`,
    );
  return segs;
}

const DELETE = Symbol('delete');

/** Resolves a sentinel against the current value; returns DELETE to remove the key. */
function applySentinel(s: Sentinel, current: unknown, nowIso: string, where: string): unknown {
  switch (s.__op) {
    case 'increment': {
      if (current === undefined) return s.by;
      if (typeof current !== 'number')
        throw new BatchError(`increment on non-number field at ${where}`);
      return current + s.by;
    }
    case 'arrayUnion': {
      if (current !== undefined && !Array.isArray(current))
        throw new BatchError(`arrayUnion on non-array field at ${where}`);
      const out: unknown[] = Array.isArray(current) ? [...current] : [];
      const seen = new Set(out.map(stableKey));
      for (const item of s.items) {
        const k = stableKey(item);
        if (!seen.has(k)) {
          seen.add(k);
          out.push(deepClone(resolveValue(item, nowIso, where)));
        }
      }
      return out;
    }
    case 'arrayRemove': {
      if (current !== undefined && !Array.isArray(current))
        throw new BatchError(`arrayRemove on non-array field at ${where}`);
      if (current === undefined) return [];
      const rm = new Set(s.items.map(stableKey));
      return current.filter((x) => !rm.has(stableKey(x)));
    }
    case 'deleteField':
      return DELETE;
    case 'serverTime':
      return nowIso;
  }
}

/** Resolves sentinels nested in a fresh value (no existing value to build on). */
function resolveValue(v: unknown, nowIso: string, where: string): unknown {
  if (isSentinel(v)) {
    const r = applySentinel(v, undefined, nowIso, where);
    return r === DELETE ? undefined : r;
  }
  if (isPlainObject(v)) {
    const out: Doc = {};
    for (const k of Object.keys(v)) {
      const r = isSentinel(v[k])
        ? applySentinel(v[k], undefined, nowIso, `${where}.${k}`)
        : resolveValue(v[k], nowIso, `${where}.${k}`);
      if (r !== DELETE) out[k] = r;
    }
    return out;
  }
  return deepClone(v);
}

function mergeInto(target: Doc, data: Doc, nowIso: string, where: string): void {
  for (const k of Object.keys(data)) {
    const v = data[k];
    const at = `${where}.${k}`;
    if (isSentinel(v)) {
      const r = applySentinel(v, target[k], nowIso, at);
      if (r === DELETE) delete target[k];
      else target[k] = r;
    } else if (isPlainObject(v)) {
      if (!isPlainObject(target[k])) target[k] = {};
      mergeInto(target[k] as Doc, v, nowIso, at);
    } else {
      target[k] = deepClone(v);
    }
  }
}

function updateInto(target: Doc, fields: Doc, nowIso: string, path: string): void {
  for (const key of Object.keys(fields)) {
    const parts = key.split('.');
    if (parts.some((p) => p === '')) throw new BatchError(`Invalid field path "${key}" at ${path}`);
    let cur = target;
    for (const p of parts.slice(0, -1)) {
      if (!isPlainObject(cur[p])) cur[p] = {};
      cur = cur[p] as Doc;
    }
    const last = parts[parts.length - 1];
    const v = fields[key];
    const where = `${path}:${key}`;
    if (isSentinel(v)) {
      const r = applySentinel(v, cur[last], nowIso, where);
      if (r === DELETE) delete cur[last];
      else cur[last] = r;
    } else {
      cur[last] = resolveValue(v, nowIso, where);
    }
  }
}

export function applyOps(
  store: ReadonlyMap<string, Record<string, unknown>>,
  ops: WriteOp[],
  nowIso: string,
): Map<string, Record<string, unknown>> {
  if (ops.length > MAX_BATCH_OPS)
    throw new BatchError(`Batch has ${ops.length} ops; the maximum is ${MAX_BATCH_OPS}`);
  const next = new Map(store);
  for (const op of ops) {
    validatePath(op.path, 'doc');
    switch (op.kind) {
      case 'set': {
        const existing = op.merge ? next.get(op.path) : undefined;
        const doc: Doc = existing ? deepClone(existing) : {};
        if (op.merge) mergeInto(doc, op.data, nowIso, op.path);
        else {
          const resolved = resolveValue(op.data, nowIso, op.path) as Doc;
          Object.assign(doc, resolved);
        }
        next.set(op.path, doc);
        break;
      }
      case 'update': {
        const existing = next.get(op.path);
        if (!existing) throw new BatchError(`Cannot update missing document ${op.path}`);
        const doc = deepClone(existing);
        updateInto(doc, op.fields, nowIso, op.path);
        next.set(op.path, doc);
        break;
      }
      case 'delete':
        next.delete(op.path);
        break;
      default:
        throw new BatchError(`Unknown op kind: ${String((op as { kind?: unknown }).kind)}`);
    }
  }
  return next;
}
