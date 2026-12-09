import { expect, it } from 'vitest';
import type { Bag } from '../../types.ts';
import { buildDashboard } from './dashboard.ts';

const today = '2026-12-04';

const bag = (id: string, fields: Partial<Bag> = {}): Bag => ({
  id,
  roaster: 'Roaster',
  name: 'Coffee',
  distributor: 'Shop',
  roastDate: '2026-11-01',
  purchased: '2026-12',
  grams: 100,
  costCents: 1000,
  consumedG: 0,
  portions: {},
  note: '',
  archived: false,
  ...fields,
});

it('shows chronological, gram-weighted monthly prices and counts finished bags in spend', () => {
  const bags = [
    bag('normal'),
    bag('archived', { grams: 300, costCents: 9000, archived: true, distributor: ' shop ' }),
    bag('finished', { purchased: '2026-10', consumedG: 100, distributor: '' }),
  ];

  const dashboard = buildDashboard(bags, today, 3);
  expect(dashboard.months).toEqual([
    { month: '2026-10', cents: 1000, centsPerGram: 10 },
    { month: '2026-12', cents: 10000, centsPerGram: 25 },
  ]);
  expect(dashboard.bySeller).toEqual([
    { name: 'Shop', key: 'shop', bags: 2, cents: 10000 },
    { name: '', key: '', bags: 1, cents: 1000 },
  ]);
  expect(dashboard.purchaseAverageCents).toBe(5500);
  expect(dashboard.rollingAverageCents).toBe(3667);
  expect(buildDashboard(bags, today, 1).rollingAverageCents).toBe(10000);
  expect(dashboard.stock).toEqual({ shelfG: 100, frozenG: 0, totalG: 100 });
});

it('orders dated open bags by shelf age or the oldest remaining frozen portion age', () => {
  const frozen = bag('frozen', {
    roastDate: '2026-10-01',
    portions: {
      first: { grams: 30, consumedG: 0, frozenOn: '2026-10-15' },
      older: { grams: 30, consumedG: 0, frozenOn: '2026-11-20' },
      finished: { grams: 40, consumedG: 40, frozenOn: '2026-11-30' },
    },
  });
  const shelf = bag('shelf');
  const fresh = bag('fresh', { roastDate: '2026-12-02' });
  const dashboard = buildDashboard(
    [fresh, shelf, frozen, bag('unknown', { roastDate: null }), bag('done', { consumedG: 100 })],
    today,
    3,
  );
  expect(dashboard.oldestBags).toEqual([
    { bag: frozen, ageDays: 50, frozen: true },
    { bag: shelf, ageDays: 33, frozen: false },
    { bag: fresh, ageDays: 2, frozen: false },
  ]);
});

it('returns zero summaries and empty series before purchases', () => {
  expect(buildDashboard([], today, 3)).toEqual({
    stock: { shelfG: 0, frozenG: 0, totalG: 0 },
    totalSpendCents: 0,
    purchaseAverageCents: 0,
    rollingAverageCents: 0,
    months: [],
    byRoaster: [],
    bySeller: [],
    oldestBags: [],
  });
});

it('leaves in-transit bags out of every dashboard figure', () => {
  const bags = [
    bag('here'),
    bag('coming', { inTransit: true, costCents: 4000, purchased: '2026-12' }),
  ];
  const dashboard = buildDashboard(bags, today, 3);
  expect(dashboard.stock.totalG).toBe(100);
  expect(dashboard.totalSpendCents).toBe(1000);
  expect(dashboard.months).toEqual([{ month: '2026-12', cents: 1000, centsPerGram: 10 }]);
  expect(dashboard.byRoaster).toEqual([{ name: 'Roaster', key: 'roaster', bags: 1, cents: 1000 }]);
  expect(dashboard.bySeller).toEqual([{ name: 'Shop', key: 'shop', bags: 1, cents: 1000 }]);
  expect(dashboard.oldestBags.map((open) => open.bag.id)).toEqual(['here']);
});
