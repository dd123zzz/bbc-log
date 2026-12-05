import type { WriteOp } from '../../data/repo.ts';
import type { Bag, Cents, Grams } from '../../types.ts';
import { monthKeyOf } from '../dates/index.ts';
import type { Order, OrderItem } from '../orders/types.ts';
import { bagPath } from '../writes/paths.ts';
import { largestRemainder } from './largestRemainder.ts';

export class SplitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SplitError';
  }
}

interface PersonShare {
  grams: Grams;
  coffeeCents: Cents;
  extrasCents: Cents;
  totalCents: Cents;
  items: Record<string, { grams: Grams; cents: Cents }>;
}

interface BagOptions {
  newBagId: (itemId: string) => string;
}

const tenths = (grams: Grams): number => Math.round(grams * 10);
const itemTenths = (item: OrderItem): number => tenths(item.bagGrams * item.qty);

export function itemCost(order: Order, item: OrderItem) {
  const coffeeCents = Math.round(item.unitPrice * item.qty * order.fxRate * 100);
  const tariffCents = Math.round((coffeeCents * order.tariffPct) / 100);
  return { coffeeCents, tariffCents, totalCents: coffeeCents + tariffCents };
}

function equalGrams(units: number, people: string[]): Record<string, Grams> {
  if (people.length === 0) return {};
  const shares = largestRemainder(
    units,
    people.map(() => 1),
  );
  return Object.fromEntries(people.map((person, index) => [person, shares[index] / 10]));
}

export function equalAlloc(item: OrderItem, people: string[]): Record<string, Grams> {
  return equalGrams(itemTenths(item), people);
}

export function overrideAlloc(
  item: OrderItem,
  people: string[],
  _current: Record<string, Grams>,
  personId: string,
  grams: Grams,
): Record<string, Grams> {
  checkAmount(grams, 'Override grams');
  const units = tenths(grams);
  const remaining = itemTenths(item) - units;
  if (remaining < 0) throw new SplitError('Override exceeds what the item holds');
  if (!people.includes(personId)) throw new SplitError(`Unknown participant ${personId}`);

  const others = equalGrams(
    remaining,
    people.filter((person) => person !== personId),
  );
  return Object.fromEntries(
    people.map((person) => [person, person === personId ? units / 10 : others[person]]),
  );
}

function checkAmount(amount: number, label: string): void {
  if (!Number.isFinite(amount) || amount < 0) {
    throw new SplitError(`${label} must be finite and nonnegative`);
  }
}

export function validateOrder(order: Order): void {
  checkAmount(order.fxRate, 'Exchange rate');
  checkAmount(order.tariffPct, 'Tariff');
  const capacity = new Map<string, number>();
  for (const item of order.items) {
    checkAmount(item.bagGrams, 'Bag grams');
    checkAmount(item.qty, 'Quantity');
    checkAmount(item.unitPrice, 'Unit price');
    capacity.set(item.id, itemTenths(item));
  }
  for (const extra of order.extras) checkAmount(extra.amountCents, 'Extra amount');
  for (const payment of order.payments) checkAmount(payment.amountCents, 'Payment amount');

  const people = new Set(order.participants);
  for (const [itemId, allocation] of Object.entries(order.alloc)) {
    let allocated = 0;
    for (const [person, grams] of Object.entries(allocation)) {
      if (!people.has(person)) throw new SplitError(`Unknown participant ${person}`);
      checkAmount(grams, 'Allocated grams');
      allocated += tenths(grams);
    }
    const available = capacity.get(itemId);
    if (available !== undefined && allocated > available) {
      throw new SplitError(`Allocation exceeds what item ${itemId} holds`);
    }
  }
}

function splitCents(cents: Cents, weights: number[]): Cents[] {
  // A draft can have no holders yet. Leave its costs unassigned until it has weight.
  return weights.some((weight) => weight > 0)
    ? largestRemainder(cents, weights)
    : weights.map(() => 0);
}

export function personShares(order: Order): Record<string, PersonShare> {
  const shares: Record<string, PersonShare> = Object.fromEntries(
    order.participants.map((person) => [
      person,
      { grams: 0, coffeeCents: 0, extrasCents: 0, totalCents: 0, items: Object.create(null) },
    ]),
  );

  for (const item of order.items) {
    const allocation = Object.hasOwn(order.alloc, item.id) ? order.alloc[item.id] : {};
    const weights = order.participants.map((person) =>
      Object.hasOwn(allocation, person) ? tenths(allocation[person]) : 0,
    );
    const cents = splitCents(itemCost(order, item).totalCents, weights);
    order.participants.forEach((person, index) => {
      if (weights[index] === 0) return;
      const share = shares[person];
      const grams = weights[index] / 10;
      share.items[item.id] = { grams, cents: cents[index] };
      share.grams = (tenths(share.grams) + weights[index]) / 10;
      share.coffeeCents += cents[index];
    });
  }

  const extras = order.extras.reduce((sum, extra) => sum + extra.amountCents, 0);
  const extrasShares = splitCents(
    extras,
    order.participants.map((person) => tenths(shares[person].grams)),
  );
  order.participants.forEach((person, index) => {
    const share = shares[person];
    share.extrasCents = extrasShares[index];
    share.totalCents = share.coffeeCents + share.extrasCents;
  });
  return shares;
}

export function myBags(order: Order, meId: string, opts: BagOptions): Bag[] {
  if (!order.participants.includes(meId)) return [];
  const share = personShares(order)[meId];
  const items = order.items.filter((item) => Object.hasOwn(share.items, item.id));
  const extras = splitCents(
    share.extrasCents,
    items.map((item) => tenths(share.items[item.id].grams)),
  );
  return items.map((item, index) => {
    const { grams, cents } = share.items[item.id];
    return {
      id: opts.newBagId(item.id),
      roaster: item.roaster,
      name: item.name,
      distributor: order.title,
      roastDate: null,
      purchased: monthKeyOf(order.date),
      grams,
      costCents: cents + extras[index],
      consumedG: 0,
      portions: {},
      note: '',
      orderRef: { orderId: order.id, itemId: item.id },
      archived: false,
    };
  });
}

export function saveOrderOps(uid: string, order: Order, meId: string, opts: BagOptions): WriteOp[] {
  validateOrder(order);
  return [
    { kind: 'set', path: `orders/${order.id}`, data: { ...order } },
    ...myBags(order, meId, opts).map((bag): WriteOp => ({
      kind: 'set',
      path: bagPath(uid, bag.id),
      data: { ...bag },
      merge: true,
    })),
  ];
}
