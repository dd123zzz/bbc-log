import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { WriteOp } from '../../src/data/repo.ts';
import { importInventoryCsv } from '../../src/lib/import/index.ts';
import { buildDashboard } from '../../src/lib/stats/dashboard.ts';
import { applyOps } from '../../src/lib/writes/apply.ts';
import {
  correctWeight,
  deleteEntry,
  freeze,
  logBrew,
  type UsageCtx,
} from '../../src/lib/writes/usage.ts';
import type { Bag, MonthLog } from '../../src/types.ts';

const path = resolve(__dirname, '../fixtures/private/dd-inventory.csv');
const exists = existsSync(path);
if (!exists) {
  console.info(
    'Private fixture tests/fixtures/private/dd-inventory.csv is missing; skipping golden dashboard inventory test.',
  );
}
const AS_OF = '2026-12-04';

describe.skipIf(!exists)('dashboard golden (private fixture)', () => {
  it('builds the Stage 1 inventory totals and spend breakdowns', () => {
    const { bags, warnings } = importInventoryCsv(readFileSync(path, 'utf8'), { asOf: AS_OF });
    const { stock, totalSpendCents, purchaseAverageCents, rollingAverageCents, months, byRoaster } =
      buildDashboard(bags, AS_OF, 3);

    expect(warnings).toEqual([]);
    expect(bags).toHaveLength(46);
    expect(Math.round(bags.reduce((sum, bag) => sum + bag.grams, 0) * 10) / 10).toBe(5072.1);
    expect(stock).toEqual({ totalG: 3350.8, shelfG: 3350.8, frozenG: 0 });
    expect(totalSpendCents).toBe(66870);
    expect(purchaseAverageCents).toBe(11145);
    expect(rollingAverageCents).toBe(14533);
    expect(months.map(({ month, cents }) => [month, cents])).toEqual([
      ['2026-07', 2175],
      ['2026-08', 14240],
      ['2026-09', 6856],
      ['2026-10', 9640],
      ['2026-11', 16694],
      ['2026-12', 17265],
    ]);
    expect(byRoaster[0]).toMatchObject({ name: 'TPC', cents: 16157, bags: 3 });
    expect(byRoaster.find(({ key }) => key === 'datura')).toMatchObject({ bags: 6, cents: 6656 });
    expect(byRoaster.find(({ key }) => key === 'moonwake')).toMatchObject({
      bags: 2,
      cents: 10600,
    });
  });
});

it('shows the Stage 2 replay stock split after brewing, freezing, correcting and deleting', () => {
  const bagPath = 'users/u/bags/b1';
  const logPath = 'users/u/logs/2026-12';
  const initial: Bag = {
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
  };
  let store = new Map<string, Record<string, unknown>>([[bagPath, { ...initial }]]);
  let nextId = 0;
  const ctx = (today = AS_OF): UsageCtx => ({
    uid: 'u',
    today,
    nowIso: today + 'T10:00:00.000Z',
    newId: () => 'entry-' + ++nextId,
  });
  const apply = (ops: WriteOp[]) => {
    store = applyOps(store, ops, ctx().nowIso);
  };
  const bag = () => store.get(bagPath) as unknown as Bag;
  const stock = () => buildDashboard([bag()], AS_OF, 3).stock;

  for (let i = 0; i < 3; i++) apply(logBrew(ctx(), bag(), { grams: 15 }));
  expect(stock()).toEqual({ shelfG: 705, frozenG: 0, totalG: 705 });

  apply(freeze(ctx(), bag(), { portions: [200, 18, 18, 18, 18] }));
  expect(stock()).toEqual({ shelfG: 433, frozenG: 272, totalG: 705 });

  const [vial] = Object.entries(bag().portions).find(([, portion]) => portion.grams === 18)!;
  apply(logBrew(ctx(), bag(), { grams: 18, portionId: vial }));
  expect(stock()).toEqual({ shelfG: 433, frozenG: 254, totalG: 687 });
  const vialBrew = (store.get(logPath) as unknown as MonthLog).entries.at(-1)!;

  apply(correctWeight(ctx('2026-12-20'), bag(), { measuredG: 430 }));
  expect(stock()).toEqual({ shelfG: 430, frozenG: 254, totalG: 684 });

  apply(deleteEntry(ctx(), bag(), vialBrew, '2026-12'));
  expect(stock()).toEqual({ shelfG: 430, frozenG: 272, totalG: 702 });
});
