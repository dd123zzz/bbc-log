import { describe, expect, it } from 'vitest';
import type { Bag, LogEntry } from '../../types.ts';
import { arrayRemove, arrayUnion, deleteField, increment } from './ops.ts';
import { correctWeight, deleteEntry, freeze, logBrew, UsageError, type UsageCtx } from './usage.ts';
import { importBatches } from './importBatches.ts';

const mkCtx = (): UsageCtx => {
  let n = 0;
  return {
    uid: 'u',
    today: '2026-12-04',
    nowIso: '2026-12-04T10:00:00.000Z',
    newId: () => `id${++n}`,
  };
};
const bag = (over: Partial<Bag> = {}): Bag => ({
  id: 'b1',
  roaster: 'T',
  name: 'N',
  distributor: 'direct',
  roastDate: '2026-11-25',
  purchased: '2026-11',
  grams: 750,
  costCents: 7700,
  consumedG: 0,
  portions: {},
  note: '',
  archived: false,
  ...over,
});
const LOG = 'users/u/logs/2026-12';
const BAG = 'users/u/bags/b1';

describe('logBrew', () => {
  it('shelf brew', () => {
    const e: LogEntry = {
      id: 'id1',
      at: '2026-12-04T10:00:00.000Z',
      bagId: 'b1',
      kind: 'brew',
      grams: 15.1,
    };
    expect(logBrew(mkCtx(), bag(), { grams: 15.06 })).toEqual([
      { kind: 'set', path: LOG, merge: true, data: { entries: arrayUnion(e), v: 1 } },
      { kind: 'update', path: BAG, fields: { consumedG: increment(15.1), lastDoseG: 15.1 } },
    ]);
  });
  it('portion brew with note', () => {
    const b = bag({ portions: { p1: { grams: 18, consumedG: 0, frozenOn: '2026-12-04' } } });
    const e: LogEntry = {
      id: 'id1',
      at: '2026-12-04T10:00:00.000Z',
      bagId: 'b1',
      kind: 'brew',
      grams: 18,
      portionId: 'p1',
      note: 'x',
    };
    expect(logBrew(mkCtx(), b, { grams: 18, portionId: 'p1', note: 'x' })).toEqual([
      { kind: 'set', path: LOG, merge: true, data: { entries: arrayUnion(e), v: 1 } },
      {
        kind: 'update',
        path: BAG,
        fields: { 'portions.p1.consumedG': increment(18), lastDoseG: 18 },
      },
    ]);
  });
  it('rejects', () => {
    const b = bag({
      consumedG: 740,
      portions: { p1: { grams: 5, consumedG: 0, frozenOn: '2026-12-04' } },
    });
    expect(() => logBrew(mkCtx(), b, { grams: 0 })).toThrow(UsageError);
    expect(() => logBrew(mkCtx(), b, { grams: -1 })).toThrow(UsageError);
    expect(() => logBrew(mkCtx(), b, { grams: 6 })).toThrow(UsageError); // shelf is 5
    expect(() => logBrew(mkCtx(), b, { grams: 6, portionId: 'p1' })).toThrow(UsageError);
    expect(() => logBrew(mkCtx(), b, { grams: 1, portionId: 'nope' })).toThrow(UsageError);
  });
});

describe('correctWeight', () => {
  it('shelf correction', () => {
    const b = bag({ consumedG: 45 });
    const e: LogEntry = {
      id: 'id1',
      at: '2026-12-04T10:00:00.000Z',
      bagId: 'b1',
      kind: 'correct',
      grams: -5,
    };
    expect(correctWeight(mkCtx(), b, { measuredG: 710 })).toEqual([
      { kind: 'set', path: LOG, merge: true, data: { entries: arrayUnion(e), v: 1 } },
      { kind: 'update', path: BAG, fields: { consumedG: increment(-5) } },
    ]);
  });
  it('portion correction', () => {
    const b = bag({ portions: { p1: { grams: 18, consumedG: 0, frozenOn: '2026-12-04' } } });
    const ops = correctWeight(mkCtx(), b, { measuredG: 15, portionId: 'p1' });
    expect(ops).toHaveLength(2);
    expect(ops[1]).toEqual({
      kind: 'update',
      path: BAG,
      fields: { 'portions.p1.consumedG': increment(3) },
    });
  });
  it('same weight returns []', () => {
    expect(correctWeight(mkCtx(), bag({ consumedG: 45 }), { measuredG: 705 })).toEqual([]);
  });
  it('rejects', () => {
    expect(() => correctWeight(mkCtx(), bag(), { measuredG: -1 })).toThrow(UsageError);
    expect(() => correctWeight(mkCtx(), bag(), { measuredG: 751 })).toThrow(UsageError);
    expect(() => correctWeight(mkCtx(), bag(), { measuredG: 1, portionId: 'x' })).toThrow(
      UsageError,
    );
  });
});

describe('freeze', () => {
  it('creates portions', () => {
    const e: LogEntry = {
      id: 'id3',
      at: '2026-12-04T10:00:00.000Z',
      bagId: 'b1',
      kind: 'freeze',
      grams: 30,
      portionIds: ['id1', 'id2'],
    };
    expect(freeze(mkCtx(), bag(), { portions: [20, 10] })).toEqual([
      { kind: 'set', path: LOG, merge: true, data: { entries: arrayUnion(e), v: 1 } },
      {
        kind: 'update',
        path: BAG,
        fields: {
          'portions.id1': { grams: 20, consumedG: 0, frozenOn: '2026-12-04' },
          'portions.id2': { grams: 10, consumedG: 0, frozenOn: '2026-12-04' },
        },
      },
    ]);
  });
  it('rejects', () => {
    expect(() => freeze(mkCtx(), bag(), { portions: [] })).toThrow(UsageError);
    expect(() => freeze(mkCtx(), bag(), { portions: [10, 0] })).toThrow(UsageError);
    expect(() => freeze(mkCtx(), bag(), { portions: [751] })).toThrow(UsageError);
  });
});

describe('deleteEntry', () => {
  const at = '2026-12-04T10:00:00.000Z';
  it('reverses a shelf brew', () => {
    const e: LogEntry = { id: 'x', at, bagId: 'b1', kind: 'brew', grams: 15 };
    expect(deleteEntry(mkCtx(), bag({ consumedG: 15 }), e, '2026-12')).toEqual([
      { kind: 'set', path: LOG, merge: true, data: { entries: arrayRemove(e), v: 1 } },
      { kind: 'update', path: BAG, fields: { consumedG: increment(-15) } },
    ]);
  });
  it('reverses a portion correction', () => {
    const b = bag({ portions: { p1: { grams: 18, consumedG: 3, frozenOn: '2026-12-04' } } });
    const e: LogEntry = { id: 'x', at, bagId: 'b1', kind: 'correct', grams: -3, portionId: 'p1' };
    expect(deleteEntry(mkCtx(), b, e, '2026-12')[1]).toEqual({
      kind: 'update',
      path: BAG,
      fields: { 'portions.p1.consumedG': increment(3) },
    });
  });
  it('rejects when the portion is gone', () => {
    const e: LogEntry = { id: 'x', at, bagId: 'b1', kind: 'brew', grams: 5, portionId: 'gone' };
    expect(() => deleteEntry(mkCtx(), bag(), e, '2026-12')).toThrow(UsageError);
  });
  it('reverses a freeze', () => {
    const b = bag({
      portions: {
        p1: { grams: 18, consumedG: 0, frozenOn: '2026-12-04' },
        p2: { grams: 18, consumedG: 0, frozenOn: '2026-12-04' },
      },
    });
    const e: LogEntry = {
      id: 'x',
      at,
      bagId: 'b1',
      kind: 'freeze',
      grams: 36,
      portionIds: ['p1', 'p2'],
    };
    expect(deleteEntry(mkCtx(), b, e, '2026-12')).toEqual([
      { kind: 'set', path: LOG, merge: true, data: { entries: arrayRemove(e), v: 1 } },
      {
        kind: 'update',
        path: BAG,
        fields: { 'portions.p1': deleteField(), 'portions.p2': deleteField() },
      },
    ]);
  });
  it('rejects freeze delete when a portion was used or is missing', () => {
    const e: LogEntry = {
      id: 'x',
      at,
      bagId: 'b1',
      kind: 'freeze',
      grams: 36,
      portionIds: ['p1', 'p2'],
    };
    const used = bag({
      portions: {
        p1: { grams: 18, consumedG: 0, frozenOn: '2026-12-04' },
        p2: { grams: 18, consumedG: 1, frozenOn: '2026-12-04' },
      },
    });
    expect(() => deleteEntry(mkCtx(), used, e, '2026-12')).toThrow('portion already used');
    expect(() => deleteEntry(mkCtx(), bag(), e, '2026-12')).toThrow(UsageError);
  });
});

describe('importBatches', () => {
  it('chunks sets by maxOps', () => {
    const bags = ['a', 'b', 'c', 'd', 'e'].map((id) => bag({ id }));
    const out = importBatches('u', bags, { maxOps: 2 });
    expect(out.map((b) => b.length)).toEqual([2, 2, 1]);
    expect(out[0][0]).toEqual({ kind: 'set', path: 'users/u/bags/a', data: bags[0] });
    expect(importBatches('u', bags)).toHaveLength(1);
    expect(importBatches('u', [])).toEqual([]);
  });
});
