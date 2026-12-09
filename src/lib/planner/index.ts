import type { Cents, DateKey, Grams } from '../../types.ts';
import type { Order, OrderItem } from '../orders/types.ts';
import { equalAlloc } from '../splits/index.ts';

export interface PlanCoffee {
  id: string;
  roaster: string;
  name: string;
  bagGrams: Grams;
  bagPriceCents: Cents;
  desiredPerPersonG: Grams;
}

export interface Plan {
  coffees: readonly PlanCoffee[];
  people: number;
}

interface PlanOrderOptions {
  id: string;
  title: string;
  date: DateKey;
  ownerUid: string;
  participants: string[];
  newItemId: (coffeeId: string) => string;
}

function checkPeople(people: number): void {
  if (!Number.isSafeInteger(people) || people <= 0) {
    throw new RangeError('People must be a positive integer');
  }
}

export function planCoffee(coffee: PlanCoffee, people: number) {
  checkPeople(people);
  if (!Number.isFinite(coffee.desiredPerPersonG) || coffee.desiredPerPersonG < 0) {
    throw new RangeError('Desired grams per person must be finite and nonnegative');
  }
  if (!Number.isSafeInteger(coffee.bagPriceCents) || coffee.bagPriceCents < 0) {
    throw new RangeError('Bag price must be nonnegative whole cents');
  }
  // Integer tenths keep exact bag multiples from rounding up to another bag.
  const desiredTenths = Math.round(coffee.desiredPerPersonG * 10);
  const bagTenths = Math.round(coffee.bagGrams * 10);
  if (desiredTenths === 0) {
    return { bags: 0, totalCents: 0, perPersonCents: 0, actualPerPersonG: 0, nextLowestG: null };
  }
  if (bagTenths <= 0 || !Number.isFinite(bagTenths)) {
    throw new RangeError('Bag grams must be positive for a planned purchase');
  }

  const bags = Math.ceil((desiredTenths * people) / bagTenths);
  const totalCents = bags * coffee.bagPriceCents;
  return {
    bags,
    totalCents,
    perPersonCents: Math.round(totalCents / people),
    actualPerPersonG: Math.round((bags * bagTenths) / people) / 10,
    nextLowestG: bags > 0 ? Math.round(((bags - 1) * bagTenths) / people) / 10 : null,
  };
}

export function planTotals({ coffees, people }: Plan) {
  checkPeople(people);
  let desiredTenths = 0;
  let totalCents = 0;
  for (const coffee of coffees) {
    desiredTenths += Math.round(coffee.desiredPerPersonG * 10);
    totalCents += planCoffee(coffee, people).totalCents;
  }
  return {
    desiredPerPersonG: desiredTenths / 10,
    totalCents,
    perPersonCents: Math.round(totalCents / people),
  };
}

export function planToOrder({ coffees, people }: Plan, opts: PlanOrderOptions): Order {
  checkPeople(people);
  if (opts.participants.length !== people) {
    throw new RangeError('Participant count must match planned people');
  }
  const items: OrderItem[] = [];
  for (const coffee of coffees) {
    const { bags } = planCoffee(coffee, people);
    if (bags <= 0) continue;
    items.push({
      id: opts.newItemId(coffee.id),
      roaster: coffee.roaster,
      name: coffee.name,
      bagGrams: coffee.bagGrams,
      qty: bags,
      unitPrice: coffee.bagPriceCents / 100,
    });
  }
  return {
    id: opts.id,
    title: opts.title,
    status: 'ordered',
    date: opts.date,
    ownerUid: opts.ownerUid,
    viewerUids: [],
    currency: 'USD',
    fxRate: 1,
    tariffPct: 0,
    participants: [...opts.participants],
    items,
    alloc: Object.fromEntries(items.map((item) => [item.id, equalAlloc(item, opts.participants)])),
    extras: [],
    payments: [],
    v: 1,
  };
}
