import { describe, expect, it } from 'vitest';
import type { Bag, LogEntry } from '../../types.ts';
import { arrayRemove, arrayUnion, deleteField, increment } from './ops.ts';
import { correctWeight, deleteEntry, freeze, logBrew, UsageError, type UsageCtx } from './usage.ts';
import { importBatches, planImport } from './importBatches.ts';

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

describe('in-transit bags', () => {
  const inTransit = bag({ inTransit: true });
  it('refuses to brew, correct, or freeze a bag that is still on the way', () => {
    expect(() => logBrew(mkCtx(), inTransit, { grams: 15 })).toThrow(UsageError);
    expect(() => correctWeight(mkCtx(), inTransit, { measuredG: 700 })).toThrow(UsageError);
    expect(() => freeze(mkCtx(), inTransit, { portions: [50] })).toThrow(UsageError);
    expect(() => logBrew(mkCtx(), bag(), { grams: 15 })).not.toThrow();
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

describe('delete guards', () => {
  const at = '2026-12-04T10:00:00.000Z';
  const fz: LogEntry = {
    id: 'f',
    at,
    bagId: 'b1',
    kind: 'freeze',
    grams: 18,
    portionIds: ['p1'],
  };
  it('freeze undo works after float-drifting brews are deleted', () => {
    let b = bag({
      grams: 750,
      portions: { p1: { grams: 18, consumedG: 0, frozenOn: '2026-12-04' } },
    });
    const brews: LogEntry[] = [];
    for (const g of [0.1, 0.2]) {
      logBrew(mkCtx(), b, { grams: g, portionId: 'p1' });
      brews.push({ id: `b${g}`, at, bagId: 'b1', kind: 'brew', grams: g, portionId: 'p1' });
      b = {
        ...b,
        portions: { p1: { ...b.portions.p1, consumedG: b.portions.p1.consumedG + g } },
      };
    }
    expect(b.portions.p1.consumedG).not.toBe(0.3); // 0.30000000000000004
    for (const e of brews) {
      b = {
        ...b,
        portions: { p1: { ...b.portions.p1, consumedG: b.portions.p1.consumedG - e.grams } },
      };
    }
    expect(b.portions.p1.consumedG).not.toBe(0);
    expect(() => deleteEntry(mkCtx(), b, fz, '2026-12', [fz])).not.toThrow();
  });
  it('rejects deleting an entry that is no longer present', () => {
    const e: LogEntry = { id: 'x', at, bagId: 'b1', kind: 'brew', grams: 5 };
    expect(() => deleteEntry(mkCtx(), bag({ consumedG: 5 }), e, '2026-12', [])).toThrow(
      'entry already deleted',
    );
    expect(deleteEntry(mkCtx(), bag({ consumedG: 5 }), e, '2026-12', [e])).toHaveLength(2);
  });
  it('rejects freeze delete when any entry references its portion', () => {
    const b = bag({ portions: { p1: { grams: 18, consumedG: 0, frozenOn: '2026-12-04' } } });
    const c: LogEntry = { id: 'c', at, bagId: 'b1', kind: 'correct', grams: 0, portionId: 'p1' };
    expect(() => deleteEntry(mkCtx(), b, fz, '2026-12', [fz, c])).toThrow('portion already used');
  });
});

describe('planImport', () => {
  const mk = (id: string) => bag({ id });
  it('skips existing ids by default and replaces on opt-in', () => {
    const bags = [mk('1'), mk('2'), mk('3')];
    const d = planImport(bags, ['2']);
    expect(d.toWrite.map((b) => b.id)).toEqual(['1', '3']);
    expect(d.skipped.map((b) => b.id)).toEqual(['2']);
    const r = planImport(bags, ['2'], { replace: true });
    expect(r.toWrite).toHaveLength(3);
    expect(r.skipped).toHaveLength(0);
  });
});

it('allows each usage action at 1,999 entries, then requires freeing space in that month', () => {
  const current = bag();
  const appenders = [
    (ctx: UsageCtx) => logBrew(ctx, current, { grams: 15 }),
    (ctx: UsageCtx) => correctWeight(ctx, current, { measuredG: 700 }),
    (ctx: UsageCtx) => freeze(ctx, current, { portions: [25, 25] }),
  ];
  for (const append of appenders) {
    expect(append({ ...mkCtx(), monthEntryCount: 1999 })).toHaveLength(2);
    for (const monthEntryCount of [2000, 2001]) {
      expect(() => append({ ...mkCtx(), monthEntryCount })).toThrow(
        'The 2026-12 usage log is full',
      );
    }
  }
  const ctx = { ...mkCtx(), monthEntryCount: 2000 };
  const entry: LogEntry = {
    id: 'used',
    at: ctx.nowIso,
    bagId: current.id,
    kind: 'brew',
    grams: 15,
  };
  expect(deleteEntry(ctx, current, entry, '2026-12', [entry])).toHaveLength(2);
  expect(correctWeight(ctx, current, { measuredG: current.grams })).toEqual([]);
});
