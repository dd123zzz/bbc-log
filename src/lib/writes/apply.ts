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

/** Checks a leaf (non-map, non-array, non-sentinel) value the way Firestore does. */
function checkLeaf(v: unknown, where: string): void {
  if (v === undefined) throw new BatchError(`undefined is not allowed at ${where}`);
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new BatchError(`Non-finite number at ${where}`);
    return;
  }
  throw new BatchError(`Unsupported value (${typeof v}) at ${where}`);
}

/** Validates plain data that may not contain sentinels (array contents, sentinel items). */
function validateData(v: unknown, where: string): void {
  if (isSentinel(v)) throw new BatchError(`Sentinel ${v.__op} not allowed at ${where}`);
  if (Array.isArray(v)) {
    v.forEach((x, i) => validateData(x, `${where}[${i}]`));
  } else if (typeof v === 'object' && v !== null) {
    if (!isPlainObject(v)) throw new BatchError(`Non-plain object at ${where}`);
    for (const k of Object.keys(v)) validateData(v[k], `${where}.${k}`);
  } else {
    checkLeaf(v, where);
  }
}

/** Resolves a sentinel against the current value; returns DELETE to remove the key. */
function applySentinel(s: Sentinel, current: unknown, nowIso: string, where: string): unknown {
  switch (s.__op) {
    case 'increment': {
      if (typeof s.by !== 'number' || !Number.isFinite(s.by))
        throw new BatchError(`increment needs a finite number at ${where}`);
      return typeof current === 'number' ? current + s.by : s.by;
    }
    case 'arrayUnion': {
      s.items.forEach((x, i) => validateData(x, `${where}.arrayUnion[${i}]`));
      const out: unknown[] = Array.isArray(current) ? [...current] : [];
      const seen = new Set(out.map(stableKey));
      for (const item of s.items) {
        const k = stableKey(item);
        if (!seen.has(k)) {
          seen.add(k);
          out.push(deepClone(item));
        }
      }
      return out;
    }
    case 'arrayRemove': {
      s.items.forEach((x, i) => validateData(x, `${where}.arrayRemove[${i}]`));
      if (!Array.isArray(current)) return [];
      const rm = new Set(s.items.map(stableKey));
      return current.filter((x) => !rm.has(stableKey(x)));
    }
    case 'deleteField':
      return DELETE;
    case 'serverTime':
      return nowIso;
  }
}

/** Resolves a fresh value (no existing value to build on). deleteField is not allowed here. */
function resolveValue(v: unknown, nowIso: string, where: string): unknown {
  if (isSentinel(v)) {
    const r = applySentinel(v, undefined, nowIso, where);
    if (r === DELETE) throw new BatchError(`deleteField not allowed at ${where}`);
    return r;
  }
  if (Array.isArray(v)) {
    validateData(v, where);
    return deepClone(v);
  }
  if (typeof v === 'object' && v !== null) {
    if (!isPlainObject(v)) throw new BatchError(`Non-plain object at ${where}`);
    const out: Doc = {};
    for (const k of Object.keys(v)) out[k] = resolveValue(v[k], nowIso, `${where}.${k}`);
    return out;
  }
  checkLeaf(v, where);
  return v;
}

function mergeInto(target: Doc, data: Doc, nowIso: string, where: string): void {
  for (const k of Object.keys(data)) {
    const v = data[k];
    const at = `${where}.${k}`;
    if (isSentinel(v)) {
      const r = applySentinel(v, target[k], nowIso, at);
      if (r === DELETE) delete target[k];
      else target[k] = r;
    } else if (isPlainObject(v) && Object.keys(v).length > 0) {
      if (!isPlainObject(target[k])) target[k] = {};
      mergeInto(target[k] as Doc, v, nowIso, at);
    } else {
      // Empty maps replace the field (Firestore field-mask behavior); arrays/leaves are validated.
      target[k] = resolveValue(v, nowIso, at);
    }
  }
}

function updateInto(target: Doc, fields: Doc, nowIso: string, path: string): void {
  const keys = Object.keys(fields);
  const split = keys.map((key) => {
    const parts = key.split('.');
    if (parts.some((p) => p === '')) throw new BatchError(`Invalid field path "${key}" at ${path}`);
    return parts;
  });
  for (let i = 0; i < keys.length; i++) {
    for (let j = 0; j < keys.length; j++) {
      if (i === j) continue;
      const a = split[i];
      const b = split[j];
      if (a.length <= b.length && a.every((p, n) => p === b[n]))
        throw new BatchError(`Overlapping update fields "${keys[i]}" and "${keys[j]}" at ${path}`);
    }
  }
  keys.forEach((key, i) => {
    const parts = split[i];
    const v = fields[key];
    const where = `${path}:${key}`;
    const isDelete = isSentinel(v) && v.__op === 'deleteField';
    let cur = target;
    for (const p of parts.slice(0, -1)) {
      if (!isPlainObject(cur[p])) {
        if (isDelete) return; // nothing to delete; don't create or alter the parent
        cur[p] = {};
      }
      cur = cur[p] as Doc;
    }
    const last = parts[parts.length - 1];
    if (isSentinel(v)) {
      const r = applySentinel(v, cur[last], nowIso, where);
      if (r === DELETE) delete cur[last];
      else cur[last] = r;
    } else {
      cur[last] = resolveValue(v, nowIso, where);
    }
  });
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
        if (!isPlainObject(op.data)) throw new BatchError(`set data must be a plain object`);
        const existing = op.merge ? next.get(op.path) : undefined;
        const doc: Doc = existing ? deepClone(existing) : {};
        if (op.merge) mergeInto(doc, op.data, nowIso, op.path);
        else Object.assign(doc, resolveValue(op.data, nowIso, op.path) as Doc);
        next.set(op.path, doc);
        break;
      }
      case 'update': {
        const existing = next.get(op.path);
        if (!existing) throw new BatchError(`Cannot update missing document ${op.path}`);
        if (!isPlainObject(op.fields)) throw new BatchError(`update fields must be a plain object`);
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
