import type { WriteOp } from '../../data/repo.ts';
import type { Bag, Cents, Grams, Order, OrderItem, Person, Settings } from '../../types.ts';
import { MAX_ORDER_VIEWERS, viewerLimitMessage } from '../access/grants.ts';
import { paymentLimitMessage, MAX_ORDER_PAYMENTS } from '../settle/paymentLimit.ts';
import { isDateKey } from '../dates/index.ts';
import { orderPurchasedMonth, orderSeller } from '../orders/status.ts';
import { bagPath } from '../writes/paths.ts';
import { deleteField } from '../writes/ops.ts';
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

interface SaveOrderOptions extends BagOptions {
  existingBags: Bag[];
  people?: readonly Person[];
  access?: Pick<Settings, 'accessRevision' | 'grants'>;
}

export function orderPeople(order: Order, settingsPeople: readonly Person[]): Person[] {
  const byId = new Map(settingsPeople.map((person) => [person.id, person]));
  return order.participants.map((id) => {
    const snapshot = order.people && Object.hasOwn(order.people, id) ? order.people[id] : undefined;
    return snapshot
      ? { ...snapshot, id }
      : (byId.get(id) ?? { id, name: 'Unknown', initials: '?' });
  });
}

export function sharedOrderPeople(order: Order, ownerName?: string): Person[] {
  // Orders created by the editor and planner store the owner's participant first.
  const people = orderPeople(order, []);
  const owner = people[0];
  if (owner && (!order.people?.[owner.id]?.name?.trim() || owner.name === 'Me')) {
    people[0] = { ...owner, name: ownerName?.trim() || 'Order owner' };
  }
  return people;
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

function checkCents(amount: number, label: string): void {
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw new SplitError(label + ' must be nonnegative whole cents');
  }
}

export function validateOrder(order: Order): void {
  if (order.seller !== undefined && typeof order.seller !== 'string') {
    throw new SplitError('Seller must be text');
  }
  if (order.status !== undefined && order.status !== 'ordered' && order.status !== 'received') {
    throw new SplitError('Order status must be ordered or received');
  }
  if (order.receivedOn !== undefined && !isDateKey(order.receivedOn)) {
    throw new SplitError('Received date must be a valid date');
  }
  if (!Number.isFinite(order.fxRate) || order.fxRate <= 0) {
    throw new SplitError('Exchange rate must be finite and greater than 0');
  }
  checkAmount(order.tariffPct, 'Tariff');
  const people = new Set(order.participants);
  if (people.size !== order.participants.length) throw new SplitError('Duplicate participant');

  const items = new Map(order.items.map((item) => [item.id, item]));
  for (const id of Object.keys(order.alloc)) {
    if (!items.has(id)) throw new SplitError('Allocation for unknown item ' + id);
  }

  let totalAllocated = 0;
  for (const item of order.items) {
    checkAmount(item.bagGrams, 'Bag grams');
    if (item.bagGrams === 0) throw new SplitError('Bag grams must be greater than 0');
    if (!Number.isSafeInteger(item.qty) || item.qty < 1) {
      throw new SplitError('Quantity must be a whole number of at least 1');
    }
    const unitCents = Math.round(item.unitPrice * 100);
    checkCents(unitCents, 'Unit price');
    if (unitCents / 100 !== item.unitPrice) {
      throw new SplitError('Unit price must be nonnegative whole cents');
    }
    checkCents(itemCost(order, item).totalCents, 'Landed item cost');

    const available = itemTenths(item);
    if (!Number.isSafeInteger(available)) throw new SplitError('Bag weight is too large');
    const allocation = Object.hasOwn(order.alloc, item.id) ? order.alloc[item.id] : {};
    let allocated = 0;
    for (const [person, grams] of Object.entries(allocation)) {
      if (!people.has(person)) throw new SplitError('Unknown participant ' + person);
      checkAmount(grams, 'Allocated grams');
      allocated += tenths(grams);
    }
    if (allocated > available) {
      throw new SplitError('Allocation exceeds what item ' + item.id + ' holds');
    }
    if (allocated === 0 && unitCents > 0) {
      throw new SplitError((item.name || 'A priced item') + ' needs allocated grams');
    }
    totalAllocated += allocated;
  }
  for (const extra of order.extras) {
    checkCents(extra.amountCents, 'Extra amount');
    if (extra.amountCents > 0 && totalAllocated === 0) {
      throw new SplitError('Extras need allocated grams');
    }
  }
  checkCents(
    order.extras.reduce((sum, extra) => sum + extra.amountCents, 0),
    'Total extras',
  );
  for (const payment of order.payments) checkCents(payment.amountCents, 'Payment amount');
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

export function myBags(
  order: Order,
  meId: string,
  opts: BagOptions,
): (Bag & Required<Pick<Bag, 'orderRef'>>)[] {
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
      distributor: orderSeller(order),
      roastDate: null,
      purchased: orderPurchasedMonth(order),
      grams,
      costCents: cents + extras[index],
      consumedG: 0,
      portions: {},
      note: '',
      orderRef: { orderId: order.id, itemId: item.id },
      archived: false,
      ...(order.status === 'ordered' ? { inTransit: true as const } : {}),
    };
  });
}

export function saveOrderOps(
  uid: string,
  order: Order,
  meId: string,
  opts: SaveOrderOptions,
): WriteOp[] {
  validateOrder(order);
  if (order.payments.length > MAX_ORDER_PAYMENTS) {
    throw new SplitError(paymentLimitMessage(order.title));
  }
  const existing = new Map<string, Bag>();
  for (const bag of opts.existingBags) {
    const ref = bag.orderRef;
    if (ref?.orderId !== order.id) continue;
    if (existing.has(ref.itemId)) throw new SplitError('Duplicate bags for item ' + ref.itemId);
    existing.set(ref.itemId, bag);
  }
  const viewerUids = new Set<string>();
  const viewerGrants = new Set<string>();
  const currentPeople = new Map(opts.people?.map((person) => [person.id, person]));
  const people = Object.fromEntries(
    order.participants.flatMap((id) => {
      const snapshot =
        order.people && Object.hasOwn(order.people, id) ? order.people[id] : undefined;
      const current = currentPeople.get(id);
      const person = current ?? snapshot;
      if (!person) return [];
      const { name, initials, email } = person;
      const listedUid = opts.people ? current?.uid : snapshot?.uid;
      const grant = listedUid ? opts.access?.grants?.[listedUid] : undefined;
      const accountUid = !opts.access || grant?.personId === id ? listedUid : undefined;
      if (id !== meId && accountUid && accountUid !== uid && accountUid !== order.ownerUid) {
        viewerUids.add(accountUid);
        if (grant) viewerGrants.add(String(grant.revision));
      }
      return [
        [
          id,
          {
            name,
            initials,
            ...(email === undefined ? {} : { email }),
            ...(accountUid === undefined ? {} : { uid: accountUid }),
          },
        ],
      ];
    }),
  );
  if (viewerUids.size > MAX_ORDER_VIEWERS) throw new SplitError(viewerLimitMessage(order.title));
  const data = { ...order } as Order & { viewerEmails?: unknown };
  delete data.viewerEmails;
  const ops: WriteOp[] = [
    {
      kind: 'set',
      path: 'orders/' + order.id,
      data: {
        ...data,
        viewerUids: [...viewerUids],
        viewerGrants: [...viewerGrants],
        accessRevision: opts.access?.accessRevision ?? 0,
        editRevision: (order.editRevision ?? 0) + 1,
        ...(opts.people || order.people ? { people } : {}),
      },
    },
  ];
  const bags = myBags(order, meId, {
    newBagId: (itemId) => existing.get(itemId)?.id ?? opts.newBagId(itemId),
  });
  for (const bag of bags) {
    const { id, grams, costCents, orderRef, name, roaster, distributor, purchased } = bag;
    const path = bagPath(uid, id);
    const previous = existing.get(orderRef.itemId);
    if (!previous) {
      ops.push({ kind: 'set', path, data: { ...bag }, merge: true });
      continue;
    }
    const reserved = Object.values(previous.portions).reduce(
      (sum, portion) => sum + portion.grams,
      previous.consumedG,
    );
    if (tenths(grams) < tenths(reserved)) {
      throw new SplitError(name + ' has already had more coffee used or frozen');
    }
    const fields: Record<string, unknown> = { grams, costCents, orderRef, name, roaster };
    if (previous.distributor !== distributor) fields.distributor = distributor;
    if (previous.purchased !== purchased) fields.purchased = purchased;
    if (bag.inTransit === true && previous.inTransit !== true) {
      if (
        previous.consumedG !== 0 ||
        Object.keys(previous.portions).length > 0 ||
        previous.lastDoseG !== undefined
      ) {
        throw new SplitError(name + ' has already been used, so it can’t go back in transit');
      }
      fields.inTransit = true;
    }
    if (bag.inTransit !== true && previous.inTransit === true) fields.inTransit = deleteField();
    ops.push({ kind: 'update', path, fields });
    existing.delete(orderRef.itemId);
  }
  for (const bag of existing.values()) {
    if (bag.consumedG !== 0 || Object.keys(bag.portions).length > 0) {
      throw new SplitError('bag already in use');
    }
    ops.push({ kind: 'delete', path: bagPath(uid, bag.id) });
  }
  return ops;
}
