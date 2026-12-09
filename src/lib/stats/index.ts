import type { Bag, Cents, DateKey, MonthKey } from '../../types.ts';
import { addMonths, monthKeyOf } from '../dates/index.ts';
import { clamp0, frozenG, isOnHand, shelfG } from '../inventory/index.ts';

const r1 = (x: number): number => Math.round(x * 10) / 10;

export function canonicalName(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Archived bags are excluded from stock. Each bag's shelf/frozen is clamped at 0. Bags still in
 * transit (their order is Ordered) are left out of stock and of every spend figure below; they
 * count toward spend in the month they are received.
 */
export function stockOnHand(bags: Bag[]): { shelfG: number; frozenG: number; totalG: number } {
  let s = 0;
  let f = 0;
  for (const b of bags) {
    if (b.archived || !isOnHand(b)) continue;
    s += clamp0(shelfG(b));
    f += clamp0(frozenG(b));
  }
  return { shelfG: r1(s), frozenG: r1(f), totalG: r1(s + f) };
}

/** Includes archived bags. */
export function totalSpendCents(bags: Bag[]): Cents {
  return bags.reduce((a, b) => (isOnHand(b) ? a + b.costCents : a), 0);
}

/** Includes archived bags. */
export function spendByMonth(bags: Bag[]): Record<MonthKey, Cents> {
  const out: Record<MonthKey, Cents> = {};
  for (const b of bags) if (isOnHand(b)) out[b.purchased] = (out[b.purchased] ?? 0) + b.costCents;
  return out;
}

/** A month counts as a purchase month even if its bags cost $0. Includes archived bags. */
export function avgPerPurchaseMonthCents(bags: Bag[]): Cents {
  const by = spendByMonth(bags);
  const n = Object.keys(by).length;
  return n === 0 ? 0 : Math.round(totalSpendCents(bags) / n);
}

/** Includes archived bags; months without purchases count as $0. */
export function rollingAverageCents(bags: Bag[], today: DateKey, months: number): Cents {
  if (months <= 0) return 0;
  const end = monthKeyOf(today);
  const start = addMonths(end, -(months - 1));
  let sum = 0;
  for (const b of bags) {
    if (isOnHand(b) && b.purchased >= start && b.purchased <= end) sum += b.costCents;
  }
  return Math.round(sum / months);
}

export interface NameSpend {
  name: string;
  key: string;
  bags: number;
  cents: Cents;
}

export function groupByName<T>(
  items: T[],
  nameOf: (t: T) => string,
): Map<string, { name: string; items: T[] }> {
  const m = new Map<string, { name: string; items: T[] }>();
  for (const it of items) {
    const name = nameOf(it).trim().replace(/\s+/g, ' ');
    const key = canonicalName(name);
    const g = m.get(key);
    if (g) g.items.push(it);
    else m.set(key, { name, items: [it] });
  }
  return m;
}

function spendByName(bags: Bag[], nameOf: (bag: Bag) => string): NameSpend[] {
  const out: NameSpend[] = [];
  for (const [key, g] of groupByName(bags.filter(isOnHand), nameOf)) {
    out.push({ name: g.name, key, bags: g.items.length, cents: totalSpendCents(g.items) });
  }
  return out.sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}

export function spendByRoaster(bags: Bag[]): NameSpend[] {
  return spendByName(bags, (bag) => bag.roaster);
}

export function spendBySeller(bags: Bag[]): NameSpend[] {
  return spendByName(bags, (bag) => bag.distributor);
}
