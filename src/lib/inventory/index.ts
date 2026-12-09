import type { Bag, DateKey, Portion } from '../../types.ts';
import { daysBetween } from '../dates/index.ts';

const r1 = (x: number): number => Math.round(x * 10) / 10;

export function clamp0(n: number): number {
  return n > 0 ? n : 0;
}

export function frozenG(bag: Bag): number {
  let sum = 0;
  for (const p of Object.values(bag.portions)) sum += p.grams - p.consumedG;
  return r1(sum);
}

export function shelfG(bag: Bag): number {
  let held = 0;
  for (const p of Object.values(bag.portions)) held += p.grams;
  return r1(bag.grams - bag.consumedG - held);
}

export function currentG(bag: Bag): number {
  return r1(shelfG(bag) + frozenG(bag));
}

export function costPerGramCents(bag: Bag): number {
  return bag.grams === 0 ? 0 : bag.costCents / bag.grams;
}

export function roastAgeDays(bag: Bag, today: DateKey): number | null {
  if (bag.roastDate === null || shelfG(bag) <= 0) return null;
  return daysBetween(bag.roastDate, today);
}

export function portionAgeDays(bag: Bag, portion: Portion): number | null {
  if (bag.roastDate === null) return null;
  return daysBetween(bag.roastDate, portion.frozenOn);
}

/** A bag is on hand unless its order is still Ordered. */
export function isOnHand(bag: Pick<Bag, 'inTransit'>): boolean {
  return bag.inTransit !== true;
}

export function isActive(bag: Bag): boolean {
  if (bag.archived) return false;
  if (shelfG(bag) > 0) return true;
  return Object.values(bag.portions).some((p) => r1(p.grams - p.consumedG) > 0);
}

/** Portions that still hold coffee, as [id, portion] pairs. */
export function activePortions(bag: Bag): [string, Portion][] {
  if (!isOnHand(bag)) return [];
  return Object.entries(bag.portions).filter(([, p]) => r1(p.grams - p.consumedG) > 0);
}
