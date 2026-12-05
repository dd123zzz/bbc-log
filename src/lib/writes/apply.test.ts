import { describe, expect, it } from 'vitest';
import type { WriteOp } from '../../data/repo.ts';
import { applyOps, BatchError } from './apply.ts';
import { arrayRemove, arrayUnion, deleteField, increment, isSentinel, serverTime } from './ops.ts';

const NOW = '2026-01-02T03:04:05.000Z';
type Store = Map<string, Record<string, unknown>>;
const mk = (o: Record<string, Record<string, unknown>> = {}): Store => new Map(Object.entries(o));
const run = (store: Store, ...ops: WriteOp[]) => applyOps(store, ops, NOW);

describe('ops helpers', () => {
  it('build and detect sentinels', () => {
    expect(increment(2)).toEqual({ __op: 'increment', by: 2 });
    expect(arrayUnion(1, 2)).toEqual({ __op: 'arrayUnion', items: [1, 2] });
    expect(arrayRemove(1)).toEqual({ __op: 'arrayRemove', items: [1] });
    expect(deleteField()).toEqual({ __op: 'deleteField' });
    expect(serverTime()).toEqual({ __op: 'serverTime' });
    expect(isSentinel(increment(1))).toBe(true);
    expect(isSentinel({ __op: 'nope' })).toBe(false);
    expect(isSentinel(null)).toBe(false);
    expect(isSentinel([])).toBe(false);
  });
});

describe('applyOps set / delete', () => {
  it('set without merge replaces the doc', () => {
    const s = mk({ 'a/1': { x: 1, y: { z: 1 } } });
    const out = run(s, { kind: 'set', path: 'a/1', data: { y: { w: 2 } } });
    expect(out.get('a/1')).toEqual({ y: { w: 2 } });
  });

  it('set with merge deep-merges maps and replaces arrays', () => {
    const s = mk({ 'a/1': { x: 1, y: { z: 1, k: 1 }, arr: [1, 2] } });
    const out = run(s, {
      kind: 'set',
      path: 'a/1',
      merge: true,
      data: { y: { z: 9 }, arr: [3] },
    });
    expect(out.get('a/1')).toEqual({ x: 1, y: { z: 9, k: 1 }, arr: [3] });
  });

  it('set with merge creates a missing doc', () => {
    expect(run(mk(), { kind: 'set', path: 'a/1', merge: true, data: { q: 1 } }).get('a/1')).toEqual(
      {
        q: 1,
      },
    );
  });

  it('delete removes a doc and tolerates a missing one', () => {
    const s = mk({ 'a/1': { x: 1 } });
    expect(run(s, { kind: 'delete', path: 'a/1' }).has('a/1')).toBe(false);
    expect(run(s, { kind: 'delete', path: 'a/2' }).size).toBe(1);
  });

  it('resolves sentinels nested in set data', () => {
    const out = run(mk(), {
      kind: 'set',
      path: 'a/1',
      data: {
        n: increment(3),
        t: serverTime(),
        nested: { list: arrayUnion('a', 'a') },
      },
    });
    expect(out.get('a/1')).toEqual({ n: 3, t: NOW, nested: { list: ['a'] } });
  });

  it('sentinels in merge set build on existing values', () => {
    const s = mk({ 'a/1': { n: 1, m: { list: ['a'], rm: 1 } } });
    const out = run(s, {
      kind: 'set',
      path: 'a/1',
      merge: true,
      data: { n: increment(4), m: { list: arrayUnion('b'), rm: deleteField() } },
    });
    expect(out.get('a/1')).toEqual({ n: 5, m: { list: ['a', 'b'] } });
  });
});

describe('applyOps update', () => {
  it('requires the doc to exist', () => {
    expect(() => run(mk(), { kind: 'update', path: 'a/1', fields: { x: 1 } })).toThrow(BatchError);
  });

  it('resolves dotted keys, creating intermediate maps', () => {
    const s = mk({ 'a/1': { x: 1 } });
    const out = run(s, {
      kind: 'update',
      path: 'a/1',
      fields: { 'portions.p1.consumedG': 5, x: 2 },
    });
    expect(out.get('a/1')).toEqual({ x: 2, portions: { p1: { consumedG: 5 } } });
  });

  it('update replaces a map value rather than merging', () => {
    const s = mk({ 'a/1': { m: { a: 1, b: 2 } } });
    expect(run(s, { kind: 'update', path: 'a/1', fields: { m: { c: 3 } } }).get('a/1')).toEqual({
      m: { c: 3 },
    });
  });

  it('increment starts from 0 on missing and adds on number', () => {
    const s = mk({ 'a/1': { n: 2, s: 'str' } });
    const out = run(s, {
      kind: 'update',
      path: 'a/1',
      fields: { n: increment(3), 'deep.count': increment(1), neg: increment(-2) },
    });
    expect(out.get('a/1')).toEqual({ n: 5, s: 'str', deep: { count: 1 }, neg: -2 });
  });

  it('arrayUnion appends only absent items (deep equality)', () => {
    const s = mk({ 'a/1': { l: [{ a: 1, b: 2 }, 'x'] } });
    const out = run(s, {
      kind: 'update',
      path: 'a/1',
      fields: { l: arrayUnion({ b: 2, a: 1 }, 'y', 'y', { a: 2 }) },
    });
    expect(out.get('a/1')?.l).toEqual([{ a: 1, b: 2 }, 'x', 'y', { a: 2 }]);
  });

  it('arrayRemove removes all deep-equal items', () => {
    const s = mk({ 'a/1': { l: [{ a: 1, b: 2 }, 'x', { b: 2, a: 1 }, 'x', 'z'] } });
    const out = run(s, {
      kind: 'update',
      path: 'a/1',
      fields: { l: arrayRemove({ a: 1, b: 2 }, 'x') },
    });
    expect(out.get('a/1')?.l).toEqual(['z']);
  });

  it('union/remove on a missing field yield items / []', () => {
    const s = mk({ 'a/1': {} });
    const out = run(s, {
      kind: 'update',
      path: 'a/1',
      fields: { u: arrayUnion(1, 2), r: arrayRemove(1) },
    });
    expect(out.get('a/1')).toEqual({ u: [1, 2], r: [] });
  });

  it('type mismatches overwrite like Firestore', () => {
    const s = mk({ 'a/1': { n: 'str', m: 1, k: 'x' } });
    const out = run(s, {
      kind: 'update',
      path: 'a/1',
      fields: { n: increment(4), m: arrayUnion(1, 1, 2), k: arrayRemove('x') },
    });
    expect(out.get('a/1')).toEqual({ n: 4, m: [1, 2], k: [] });
  });

  it('deleteField removes the key (dotted too); serverTime writes nowIso', () => {
    const s = mk({ 'a/1': { k: 1, m: { j: 1, keep: 2 } } });
    const out = run(s, {
      kind: 'update',
      path: 'a/1',
      fields: { k: deleteField(), 'm.j': deleteField(), at: serverTime() },
    });
    expect(out.get('a/1')).toEqual({ m: { keep: 2 }, at: NOW });
  });
});

describe('applyOps batches', () => {
  it('a failing 3rd op throws BatchError and leaves the input unchanged', () => {
    const s = mk({ 'a/1': { n: 1 } });
    const snapshot = structuredClone([...s]);
    expect(() =>
      run(
        s,
        { kind: 'set', path: 'a/2', data: { v: 1 } },
        { kind: 'update', path: 'a/1', fields: { n: increment(1) } },
        { kind: 'update', path: 'a/missing', fields: { n: 1 } },
      ),
    ).toThrow(BatchError);
    expect([...s]).toEqual(snapshot);
    expect(s.has('a/2')).toBe(false);
  });

  it('later ops see earlier results', () => {
    const out = run(
      mk(),
      { kind: 'set', path: 'a/1', data: { n: 1 } },
      { kind: 'update', path: 'a/1', fields: { n: increment(1) } },
      { kind: 'update', path: 'a/1', fields: { n: increment(1) } },
      { kind: 'set', path: 'a/2', data: { v: 1 } },
      { kind: 'delete', path: 'a/2' },
    );
    expect(out.get('a/1')).toEqual({ n: 3 });
    expect(out.has('a/2')).toBe(false);
  });

  it('accepts 500 ops and rejects 501', () => {
    const mkOps = (n: number): WriteOp[] =>
      Array.from({ length: n }, (_, i) => ({ kind: 'set', path: `a/${i}`, data: { i } }));
    expect(run(mk(), ...mkOps(500)).size).toBe(500);
    expect(() => run(mk(), ...mkOps(501))).toThrow(BatchError);
  });

  it('rejects invalid paths', () => {
    for (const path of ['', 'a', 'a//b', 'a/1/b', '/a/1', 'a/1/']) {
      expect(() => run(mk(), { kind: 'set', path, data: {} })).toThrow(BatchError);
    }
  });

  it('never mutates inputs and does not alias them', () => {
    const s = mk({ 'a/1': { l: [1], m: { x: 1 } } });
    const data = { l: [1, 2], m: { y: { z: 1 } } };
    const dataCopy = structuredClone(data);
    const fields = { l: arrayUnion({ k: 1 }) };
    const fieldsCopy = structuredClone(fields);
    const before = structuredClone([...s]);
    const out = run(
      s,
      { kind: 'set', path: 'a/2', data },
      { kind: 'update', path: 'a/1', fields },
      { kind: 'set', path: 'a/1', merge: true, data: { m: { q: 1 } } },
    );
    expect([...s]).toEqual(before);
    expect(data).toEqual(dataCopy);
    expect(fields).toEqual(fieldsCopy);
    (out.get('a/2')!.m as { y: { z: number } }).y.z = 99;
    expect(data.m.y.z).toBe(1);
    (out.get('a/1')!.l as unknown[]).push('mut');
    expect(s.get('a/1')!.l).toEqual([1]);
  });
});

const upd = (fields: Record<string, unknown>) =>
  ({ kind: 'update', path: 'a/1', fields }) as WriteOp;
const setOp = (data: Record<string, unknown>, merge?: boolean) =>
  ({ kind: 'set', path: 'a/1', data, merge }) as WriteOp;

describe('Firestore validation parity', () => {
  const base = () => mk({ 'a/1': { x: 1 } });

  it('rejects undefined anywhere', () => {
    expect(() => run(mk(), setOp({ a: undefined }))).toThrow(BatchError);
    expect(() => run(mk(), setOp({ a: { b: undefined } }))).toThrow(BatchError);
    expect(() => run(mk(), setOp({ a: [1, undefined] }))).toThrow(BatchError);
    expect(() => run(base(), upd({ x: undefined }))).toThrow(BatchError);
    expect(() => run(base(), upd({ x: arrayUnion({ k: undefined }) }))).toThrow(BatchError);
    expect(() => run(base(), upd({ x: arrayRemove(undefined) }))).toThrow(BatchError);
    expect(() => run(base(), setOp({ x: undefined }, true))).toThrow(BatchError);
  });

  it('rejects sentinels inside arrays and sentinel items', () => {
    for (const sent of [serverTime(), increment(1), arrayUnion(1), arrayRemove(1), deleteField()]) {
      expect(() => run(mk(), setOp({ l: [sent] }))).toThrow(BatchError);
      expect(() => run(base(), upd({ x: arrayUnion(sent) }))).toThrow(BatchError);
      expect(() => run(base(), upd({ x: arrayRemove({ n: sent }) }))).toThrow(BatchError);
    }
  });

  it('merge with an empty map replaces the field with {}', () => {
    const s = mk({ 'a/1': { m: { a: 1 } } });
    expect(run(s, setOp({ m: {} }, true)).get('a/1')).toEqual({ m: {} });
  });

  it('deleteField restrictions', () => {
    expect(() => run(mk(), setOp({ a: deleteField() }))).toThrow(BatchError);
    expect(() => run(mk(), setOp({ m: { a: deleteField() } }))).toThrow(BatchError);
    expect(() => run(base(), upd({ m: { a: deleteField() } }))).toThrow(BatchError);
    const s = mk({ 'a/1': { x: 1, n: 5 } });
    expect(run(s, upd({ 'a.b': deleteField() })).get('a/1')).toEqual({ x: 1, n: 5 });
    expect(run(s, upd({ 'n.b': deleteField() })).get('a/1')).toEqual({ x: 1, n: 5 });
  });

  it('rejects non-finite numbers and non-plain objects', () => {
    class C {}
    for (const bad of [NaN, Infinity, -Infinity, new Date(), new C(), new Map(), () => 1]) {
      expect(() => run(mk(), setOp({ a: bad }))).toThrow(BatchError);
      expect(() => run(mk(), setOp({ a: [bad] }))).toThrow(BatchError);
      expect(() => run(base(), upd({ x: bad }))).toThrow(BatchError);
    }
    expect(() => run(base(), upd({ x: increment(NaN) }))).toThrow(BatchError);
  });

  it('rejects update keys overlapping by prefix', () => {
    const s = mk({ 'a/1': { a: { y: 1 } } });
    expect(() => run(s, upd({ a: { z: 1 }, 'a.y': 2 }))).toThrow(BatchError);
    expect(() => run(s, upd({ 'a.y': 2, a: 1 }))).toThrow(BatchError);
    expect(run(s, upd({ 'a.y': 2, 'a.z': 3 })).get('a/1')).toEqual({ a: { y: 2, z: 3 } });
  });
});
