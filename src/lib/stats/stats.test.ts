import { describe, expect, it } from 'vitest';
import type { Bag } from '../../types.ts';
import {
  avgPerPurchaseMonthCents,
  canonicalName,
  rollingAverageCents,
  spendByMonth,
  spendByRoaster,
  stockOnHand,
  totalSpendCents,
} from './index.ts';

const bag = (roaster: string, purchased: string, costCents: number, o: Partial<Bag> = {}): Bag => ({
  id: roaster + purchased + costCents,
  roaster,
  name: 'n',
  distributor: 'd',
  roastDate: null,
  purchased,
  grams: 100,
  costCents,
  consumedG: 0,
  portions: {},
  note: '',
  archived: false,
  ...o,
});

const bags = [
  bag('Datura', '2026-12', 1000),
  bag('datura ', '2026-12', 500),
  bag('Sey', '2026-10', 3000),
  bag('SEY', '2026-07', 600),
];

describe('stats', () => {
  it('canonicalName', () => {
    expect(canonicalName('  Special   Guests ')).toBe('special guests');
  });
  it('stockOnHand ignores archived', () => {
    const b = bag('a', '2026-12', 1, {
      consumedG: 20,
      portions: { p: { grams: 30, consumedG: 10, frozenOn: '2026-12-01' } },
    });
    const arch = bag('a', '2026-12', 1, { archived: true });
    expect(stockOnHand([b, arch])).toEqual({ shelfG: 50, frozenG: 20, totalG: 70 });
  });
  it('stockOnHand clamps negative shelf/frozen per bag', () => {
    const over = bag('a', '2026-12', 1, { consumedG: 130 });
    const ok = bag('a', '2026-12', 1, { consumedG: 20 });
    expect(stockOnHand([over, ok])).toEqual({ shelfG: 80, frozenG: 0, totalG: 80 });
  });
  it('archived bags count in spend; $0 month counts as purchase month', () => {
    const a = bag('a', '2026-10', 1000, { archived: true });
    const z = bag('a', '2026-11', 0);
    expect(totalSpendCents([a, z])).toBe(1000);
    expect(avgPerPurchaseMonthCents([a, z])).toBe(500);
  });
  it('totals and by month', () => {
    expect(totalSpendCents(bags)).toBe(5100);
    expect(spendByMonth(bags)).toEqual({ '2026-12': 1500, '2026-10': 3000, '2026-07': 600 });
    expect(avgPerPurchaseMonthCents(bags)).toBe(1700);
    expect(avgPerPurchaseMonthCents([])).toBe(0);
  });
  it('rolling average counts $0 months, includes current month, varies with window', () => {
    expect(rollingAverageCents(bags, '2026-12-04', 3)).toBe(1500); // Oct, Nov($0), Dec = 4500/3
    expect(rollingAverageCents(bags, '2026-12-04', 1)).toBe(1500);
    expect(rollingAverageCents(bags, '2026-12-04', 2)).toBe(750);
    expect(rollingAverageCents(bags, '2026-12-04', 6)).toBe(850); // Jul..Dec = 5100/6
    expect(rollingAverageCents(bags, '2026-12-04', 5)).toBe(900); // Aug..Dec = 4500/5
  });
  it('spendByRoaster groups case-insensitively keeping first spelling', () => {
    expect(spendByRoaster(bags)).toEqual([
      { name: 'Sey', key: 'sey', bags: 2, cents: 3600 },
      { name: 'Datura', key: 'datura', bags: 2, cents: 1500 },
    ]);
  });
  it('leaves an in-transit bag out of spend and stock until it is received', () => {
    const transit = bag('Sey', '2026-12', 4000, { inTransit: true });
    const withTransit = [...bags, transit];
    expect(totalSpendCents(withTransit)).toBe(5100);
    expect(spendByMonth(withTransit)).toEqual(spendByMonth(bags));
    expect(avgPerPurchaseMonthCents(withTransit)).toBe(avgPerPurchaseMonthCents(bags));
    expect(rollingAverageCents(withTransit, '2026-12-04', 3)).toBe(1500);
    expect(spendByRoaster(withTransit)).toEqual(spendByRoaster(bags));
    expect(stockOnHand([transit])).toEqual({ shelfG: 0, frozenG: 0, totalG: 0 });
    expect(stockOnHand([...bags, transit])).toEqual(stockOnHand(bags));

    // Received in January: it leaves transit and counts in that month.
    const arrived: Bag = { ...transit, purchased: '2027-01' };
    delete arrived.inTransit;
    expect(spendByMonth([...bags, arrived])['2027-01']).toBe(4000);
    expect(totalSpendCents([...bags, arrived])).toBe(9100);
    expect(stockOnHand([arrived]).totalG).toBe(100);
  });
});
