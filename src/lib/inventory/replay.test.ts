import { describe, expect, it } from 'vitest';
import type { Bag, LogEntry, MonthLog } from '../../types.ts';
import {
  activePortions,
  currentG,
  frozenG,
  portionAgeDays,
  roastAgeDays,
  shelfG,
} from './index.ts';
import { applyOps } from '../writes/apply.ts';
import {
  correctWeight,
  deleteEntry,
  freeze,
  logBrew,
  UsageError,
  type UsageCtx,
} from '../writes/usage.ts';
import type { WriteOp } from '../../data/repo.ts';

const BAG = 'users/u/bags/b1';
const LOG = 'users/u/logs/2026-12';

describe('Stage 2 replay golden', () => {
  let store = new Map<string, Record<string, unknown>>([
    [
      BAG,
      {
        id: 'b1',
        roaster: 'Test',
        name: 'Replay',
        distributor: 'direct',
        roastDate: '2026-11-25',
        purchased: '2026-11',
        grams: 750,
        costCents: 7700,
        consumedG: 0,
        portions: {},
        note: '',
        archived: false,
      },
    ],
  ]);
  let n = 0;
  const ctx = (today = '2026-12-04'): UsageCtx => ({
    uid: 'u',
    today,
    nowIso: `${today}T10:00:00.000Z`,
    newId: () => `p${++n}`,
  });
  const apply = (ops: WriteOp[]): void => {
    store = applyOps(store, ops, '2026-12-04T10:00:00.000Z');
  };
  const bag = (): Bag => store.get(BAG) as unknown as Bag;
  const entries = (): LogEntry[] => (store.get(LOG) as unknown as MonthLog).entries;

  it('replays the full scenario', () => {
    for (let i = 0; i < 3; i++) apply(logBrew(ctx(), bag(), { grams: 15 }));
    expect(shelfG(bag())).toBe(705);

    apply(freeze(ctx(), bag(), { portions: [200, 18, 18, 18, 18] }));
    expect(shelfG(bag())).toBe(433);
    expect(frozenG(bag())).toBe(272);
    expect(currentG(bag())).toBe(705);
    expect(Object.keys(bag().portions)).toHaveLength(5);

    const vial = Object.entries(bag().portions).find(([, p]) => p.grams === 18)![0];
    const before = entries().length;
    apply(logBrew(ctx(), bag(), { grams: 18, portionId: vial }));
    const brewEntry = entries()[before];
    expect(bag().portions[vial].grams - bag().portions[vial].consumedG).toBe(0);
    expect(frozenG(bag())).toBe(254);
    expect(currentG(bag())).toBe(687);
    expect(activePortions(bag()).map(([id]) => id)).not.toContain(vial);
    expect(activePortions(bag())).toHaveLength(4);

    expect(roastAgeDays(bag(), '2026-12-20')).toBe(25);
    for (const p of Object.values(bag().portions)) expect(portionAgeDays(bag(), p)).toBe(9);

    apply(correctWeight(ctx('2026-12-20'), bag(), { measuredG: 430 }));
    // ctx at 2026-12-20 logs into the December log as well
    expect(entries().at(-1)).toMatchObject({ kind: 'correct', grams: 3 });
    expect(shelfG(bag())).toBe(430);

    apply(deleteEntry(ctx(), bag(), brewEntry, '2026-12'));
    expect(frozenG(bag())).toBe(272);
    expect(entries()).not.toContainEqual(brewEntry);

    const snapshot = structuredClone([...store.entries()]);
    expect(() => freeze(ctx(), bag(), { portions: [500] })).toThrow(UsageError);
    expect([...store.entries()]).toEqual(snapshot);

    // Continues from the scenario state above, so it stays in this one test and
    // can't depend on test order (or fail under --sequence.shuffle).
    const e = entries();
    expect(e.map((x) => x.kind)).toEqual(['brew', 'brew', 'brew', 'freeze', 'correct']);
    const target = e[1];
    apply(deleteEntry(ctx(), bag(), target, '2026-12'));
    expect(entries()).toEqual([e[0], e[2], e[3], e[4]]);
  });
});
