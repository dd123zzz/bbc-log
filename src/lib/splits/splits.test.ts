import { describe, expect, it } from 'vitest';
import type { Bag } from '../../types.ts';
import type { Order, OrderItem } from '../orders/types.ts';
import { applyOps } from '../writes/apply.ts';
import { logBrew } from '../writes/usage.ts';
import {
  equalAlloc,
  itemCost,
  myBags,
  overrideAlloc,
  personShares,
  saveOrderOps,
  SplitError,
  validateOrder,
} from './index.ts';

const item = (id: string, bagGrams: number, unitPrice: number): OrderItem => ({
  id,
  roaster: 'Test Roaster',
  name: `Coffee ${id}`,
  bagGrams,
  unitPrice,
  qty: 1,
});

const x = item('X', 100, 40);
const y = item('Y', 200, 30);
const people = ['A', 'B', 'C', 'D'];

const order1: Order = {
  id: 'order-1',
  ownerUid: 'u',
  viewerUids: [],
  title: 'Coffee order',
  date: '2026-12-04',
  currency: 'USD',
  fxRate: 1,
  tariffPct: 0,
  items: [x, y],
  extras: [{ id: 'shipping', label: 'Shipping', amountCents: 1200 }],
  participants: people,
  alloc: { X: equalAlloc(x, people), Y: equalAlloc(y, ['A', 'B', 'C']) },
  payments: [],
  v: 1,
};

describe('splits', () => {
  it('matches the full USD order proof', () => {
    expect(order1.alloc).toEqual({
      X: { A: 25, B: 25, C: 25, D: 25 },
      Y: { A: 66.7, B: 66.7, C: 66.6 },
    });

    const shares = personShares(order1);
    expect(shares).toEqual({
      A: {
        grams: 91.7,
        coffeeCents: 2001,
        extrasCents: 367,
        totalCents: 2368,
        items: { X: { grams: 25, cents: 1000 }, Y: { grams: 66.7, cents: 1001 } },
      },
      B: {
        grams: 91.7,
        coffeeCents: 2000,
        extrasCents: 367,
        totalCents: 2367,
        items: { X: { grams: 25, cents: 1000 }, Y: { grams: 66.7, cents: 1000 } },
      },
      C: {
        grams: 91.6,
        coffeeCents: 1999,
        extrasCents: 366,
        totalCents: 2365,
        items: { X: { grams: 25, cents: 1000 }, Y: { grams: 66.6, cents: 999 } },
      },
      D: {
        grams: 25,
        coffeeCents: 1000,
        extrasCents: 100,
        totalCents: 1100,
        items: { X: { grams: 25, cents: 1000 } },
      },
    });
    expect(Object.values(shares).reduce((sum, share) => sum + share.extrasCents, 0)).toBe(1200);
    expect(Object.values(shares).reduce((sum, share) => sum + share.totalCents, 0)).toBe(8200);
  });

  it('rounds coffee before calculating tariffs on foreign-currency orders', () => {
    const eur = { ...order1, currency: 'EUR', fxRate: 1.1, tariffPct: 15 };
    expect(itemCost(eur, item('E', 100, 50))).toEqual({
      coffeeCents: 5500,
      tariffCents: 825,
      totalCents: 6325,
    });
    const secondRate = { ...eur, fxRate: 1.08305 };
    expect(itemCost(secondRate, item('F', 100, 26))).toEqual({
      coffeeCents: 2816,
      tariffCents: 422,
      totalCents: 3238,
    });
    expect(itemCost(secondRate, item('G', 100, 38))).toEqual({
      coffeeCents: 4116,
      tariffCents: 617,
      totalCents: 4733,
    });
  });

  it('keeps an override fixed and distributes the remaining grams in participant order', () => {
    const participants = ['A', 'B', 'C'];
    const current = equalAlloc(x, participants);
    const overridden = overrideAlloc(x, participants, current, 'B', 50);
    expect(overridden).toEqual({ A: 25, B: 50, C: 25 });
    expect(overrideAlloc(x, participants, current, 'B', 50.1)).toEqual({
      A: 25,
      B: 50.1,
      C: 24.9,
    });
    expect(current).toEqual({ A: 33.4, B: 33.3, C: 33.3 });
    const shares = personShares({
      ...order1,
      participants,
      items: [x],
      alloc: { X: overridden },
    });
    expect(Object.values(shares).map((share) => [share.coffeeCents, share.extrasCents])).toEqual([
      [1000, 300],
      [2000, 600],
      [1000, 300],
    ]);
  });

  it('rejects excessive, negative, and non-finite overrides', () => {
    for (const grams of [100.1, -0.1, NaN, Infinity]) {
      expect(() => overrideAlloc(x, people, order1.alloc.X, 'B', grams)).toThrow(SplitError);
    }
  });

  it('rejects over-allocation, nonparticipants, and invalid amounts', () => {
    const invalidAllocations: Order['alloc'][string][] = [
      { A: 50, B: 50.1 },
      { E: 25 },
      { A: -0.1 },
      { A: NaN },
      { A: Infinity },
    ];
    for (const allocation of invalidAllocations) {
      const invalid = { ...order1, alloc: { ...order1.alloc, X: allocation } };
      expect(() => validateOrder(invalid)).toThrow(SplitError);
      expect(() =>
        saveOrderOps('u', invalid, 'A', { newBagId: () => 'never', existingBags: [] }),
      ).toThrow(SplitError);
    }
    expect(() => validateOrder({ ...order1, fxRate: -1 })).toThrow(SplitError);
    expect(() => validateOrder({ ...order1, tariffPct: Infinity })).toThrow(SplitError);
  });

  it('assigns the whole item cost to its holders when some grams are unassigned', () => {
    const shares = personShares({ ...order1, items: [x], alloc: { X: { A: 1 } } });
    expect(shares.A).toMatchObject({ grams: 1, coffeeCents: 4000, extrasCents: 1200 });
    expect(shares.B).toMatchObject({ grams: 0, totalCents: 0, items: {} });
  });

  it('creates the order and both of my bags in one valid batch', () => {
    const opts = { newBagId: (itemId: string) => `bag-${itemId}` };
    const bags = myBags(order1, 'A', opts);
    expect(bags).toEqual([
      {
        id: 'bag-X',
        grams: 25,
        costCents: 1100,
        roaster: 'Test Roaster',
        name: 'Coffee X',
        consumedG: 0,
        portions: {},
        archived: false,
        note: '',
        roastDate: null,
        purchased: '2026-12',
        distributor: order1.title,
        orderRef: { orderId: order1.id, itemId: 'X' },
      },
      {
        id: 'bag-Y',
        grams: 66.7,
        costCents: 1268,
        roaster: 'Test Roaster',
        name: 'Coffee Y',
        consumedG: 0,
        portions: {},
        archived: false,
        note: '',
        roastDate: null,
        purchased: '2026-12',
        distributor: order1.title,
        orderRef: { orderId: order1.id, itemId: 'Y' },
      },
    ]);
    expect(bags.reduce((sum, bag) => sum + bag.costCents, 0)).toBe(2368);
    const ops = saveOrderOps('u', order1, 'A', { ...opts, existingBags: [] });
    expect(ops).toEqual([
      {
        kind: 'set',
        path: 'orders/order-1',
        data: { ...order1, viewerGrants: [], accessRevision: 0, editRevision: 1 },
      },
      { kind: 'set', path: 'users/u/bags/bag-X', data: bags[0], merge: true },
      { kind: 'set', path: 'users/u/bags/bag-Y', data: bags[1], merge: true },
    ]);
    const store = applyOps(new Map(), ops, '2026-12-04T12:00:00Z');
    expect(store.get('orders/order-1')).toEqual({
      ...order1,
      viewerGrants: [],
      accessRevision: 0,
      editRevision: 1,
    });
    expect(store.get('users/u/bags/bag-X')).toEqual(bags[0]);
    expect(store.get('users/u/bags/bag-Y')).toEqual(bags[1]);
  });

  it('conserves cents and allocated grams over 200 seeded random orders', () => {
    let state = 0x36a119ed;
    function random(max: number): number {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * max);
    }

    for (let trial = 0; trial < 200; trial++) {
      const participants = Array.from({ length: 1 + random(7) }, (_, index) => `p${index}`);
      const items = Array.from({ length: 1 + random(5) }, (_, index) => ({
        ...item(`i${index}`, (10 + random(3500)) / 10, random(10001) / 100),
        qty: 1 + random(5),
      }));
      const alloc = Object.fromEntries(
        items.map((coffee) => {
          const holders = participants.filter(() => random(2) === 1);
          if (holders.length === 0) holders.push(participants[random(participants.length)]);
          return [coffee.id, equalAlloc(coffee, holders)];
        }),
      );
      const order: Order = {
        ...order1,
        participants,
        items,
        alloc,
        fxRate: (80 + random(100)) / 100,
        tariffPct: random(26),
        extras: [
          { id: 'shipping', label: 'Shipping', amountCents: random(2000) },
          { id: 'fees', label: 'Fees', amountCents: random(2000) },
        ],
      };
      validateOrder(order);
      const shares = Object.values(personShares(order));
      const itemTotal = items.reduce((sum, coffee) => sum + itemCost(order, coffee).totalCents, 0);
      const extras = order.extras.reduce((sum, extra) => sum + extra.amountCents, 0);
      expect(shares.reduce((sum, share) => sum + share.totalCents, 0)).toBe(itemTotal + extras);
      for (const coffee of items) {
        const allocated = Object.values(alloc[coffee.id]).reduce(
          (sum, grams) => sum + Math.round(grams * 10),
          0,
        );
        const held = shares.reduce(
          (sum, share) => sum + Math.round((share.items[coffee.id]?.grams ?? 0) * 10),
          0,
        );
        expect(held).toBe(allocated);
        expect(held).toBe(Math.round(coffee.bagGrams * coffee.qty * 10));
        expect(shares.reduce((sum, share) => sum + (share.items[coffee.id]?.cents ?? 0), 0)).toBe(
          itemCost(order, coffee).totalCents,
        );
      }
    }
  });
});

describe('order validation', () => {
  function withItem(overrides: Partial<OrderItem>): Order {
    return { ...order1, items: [{ ...x, ...overrides }, y] };
  }

  it.each([
    [
      'a priced item with no allocated grams',
      { ...order1, alloc: { Y: order1.alloc.Y } },
      /needs allocated grams/,
    ],
    [
      'positive extras with no allocated grams',
      { ...order1, items: [], alloc: {} },
      /Extras need allocated grams/,
    ],
    [
      'fractional extra cents',
      { ...order1, extras: [{ ...order1.extras[0], amountCents: 1.5 }] },
      /whole cents/,
    ],
    [
      'negative extra cents',
      { ...order1, extras: [{ ...order1.extras[0], amountCents: -1 }] },
      /whole cents/,
    ],
    ['a fractional cent in the unit price', withItem({ unitPrice: 1.001 }), /whole cents/],
    ['negative unit price', withItem({ unitPrice: -1 }), /whole cents/],
    [
      'fractional payment cents',
      {
        ...order1,
        payments: [{ id: 'p', from: 'A', to: 'seller', amountCents: 1.5, at: order1.date }],
      },
      /whole cents/,
    ],
    [
      'negative payment cents',
      {
        ...order1,
        payments: [{ id: 'p', from: 'A', to: 'seller', amountCents: -1, at: order1.date }],
      },
      /whole cents/,
    ],
    ['fractional quantity', withItem({ qty: 1.5 }), /Quantity/],
    ['zero quantity', withItem({ qty: 0 }), /Quantity/],
    ['zero bag grams', withItem({ bagGrams: 0 }), /Bag grams/],
    ['negative bag grams', withItem({ bagGrams: -1 }), /Bag grams/],
    [
      'duplicate participants',
      { ...order1, participants: [...people, 'A'] },
      /Duplicate participant/,
    ],
    [
      'an unknown allocation item',
      { ...order1, alloc: { ...order1.alloc, unknown: {} } },
      /unknown item/,
    ],
    ['zero exchange rate', { ...order1, fxRate: 0 }, /Exchange rate/],
    ['negative exchange rate', { ...order1, fxRate: -1 }, /Exchange rate/],
    ['non-finite exchange rate', { ...order1, fxRate: Infinity }, /Exchange rate/],
    ['negative tariff', { ...order1, tariffPct: -1 }, /Tariff/],
  ] satisfies [string, Order, RegExp][])('rejects %s', (_label, order, message) => {
    expect(() => validateOrder(order)).toThrow(message);
  });
});

describe('saving an existing order', () => {
  const newBagId = (id: string) => 'bag-' + id;
  const nowIso = '2026-12-04T12:00:00Z';
  const xPath = 'users/u/bags/bag-X';
  const yPath = 'users/u/bags/bag-Y';

  function withBrew() {
    const original = applyOps(
      new Map(),
      saveOrderOps('u', order1, 'A', { newBagId, existingBags: [] }),
      nowIso,
    );
    const ctx = { uid: 'u', today: order1.date, nowIso, newId: () => 'brew' };
    const brewed = applyOps(
      original,
      logBrew(ctx, original.get(xPath) as unknown as Bag, { grams: 15 }),
      nowIso,
    );
    const existingBags = [brewed.get(xPath), brewed.get(yPath)] as unknown as Bag[];
    return { brewed, existingBags };
  }

  it('updates only order-derived fields and preserves a 15 g brew', () => {
    const { brewed, existingBags } = withBrew();
    const ops = saveOrderOps('u', order1, 'A', { newBagId, existingBags });
    expect(ops[1]).toEqual({
      kind: 'update',
      path: xPath,
      fields: {
        grams: 25,
        costCents: 1100,
        orderRef: { orderId: 'order-1', itemId: 'X' },
        name: x.name,
        roaster: x.roaster,
      },
    });
    expect(applyOps(brewed, ops, nowIso).get(xPath)).toMatchObject({
      consumedG: 15,
      lastDoseG: 15,
    });
  });

  it('rejects lowering Coffee X to 10 g after using 15 g', () => {
    const { existingBags } = withBrew();
    const order = {
      ...order1,
      alloc: { ...order1.alloc, X: overrideAlloc(x, people, order1.alloc.X, 'A', 10) },
    };
    expect(() => saveOrderOps('u', order, 'A', { newBagId, existingBags })).toThrow(SplitError);
  });

  it('deletes the untouched Coffee Y bag when A no longer holds coffee', () => {
    const { brewed, existingBags } = withBrew();
    const order = { ...order1, alloc: { ...order1.alloc, Y: equalAlloc(y, ['B', 'C']) } };
    const ops = saveOrderOps('u', order, 'A', { newBagId, existingBags });
    expect(ops).toContainEqual({ kind: 'delete', path: yPath });
    expect(applyOps(brewed, ops, nowIso).has(yPath)).toBe(false);
  });

  it('blocks deleting a bag that was brewed then corrected back to full', () => {
    const { existingBags } = withBrew();
    const [brewed] = existingBags;
    // consumedG is back to 0 but the bag remembers its last dose.
    brewed.consumedG = 0;
    brewed.lastDoseG = 15;
    expect(() =>
      saveOrderOps(
        'u',
        { ...order1, alloc: { ...order1.alloc, X: equalAlloc(x, ['B', 'C', 'D']) } },
        'A',
        { newBagId, existingBags },
      ),
    ).toThrow('bag already in use');
  });

  it('counts frozen portions against capacity and blocks deleting an in-use bag', () => {
    const { existingBags } = withBrew();
    const [brewed] = existingBags;
    brewed.portions = { p1: { grams: 8, consumedG: 2, frozenOn: order1.date } };
    const order = {
      ...order1,
      alloc: { ...order1.alloc, X: overrideAlloc(x, people, order1.alloc.X, 'A', 22) },
    };
    expect(() => saveOrderOps('u', order, 'A', { newBagId, existingBags })).toThrow(SplitError);
    expect(() =>
      saveOrderOps(
        'u',
        { ...order1, alloc: { ...order1.alloc, X: equalAlloc(x, ['B', 'C', 'D']) } },
        'A',
        { newBagId, existingBags },
      ),
    ).toThrow('bag already in use');
  });
});

it('grants access to linked participants and drops legacy viewer emails when re-saving', () => {
  const order = { ...order1, viewerUids: ['old-uid'], viewerEmails: ['legacy@example.com'] };
  const [write] = saveOrderOps('u', order, 'A', {
    newBagId: (id) => id,
    existingBags: [],
    people: [
      { id: 'A', name: 'Me', initials: 'ME', uid: 'u' },
      { id: 'B', name: 'B', initials: 'B', uid: 'uid-b' },
      { id: 'C', name: 'C', initials: 'C', email: 'c@example.com' },
      { id: 'E', name: 'E', initials: 'E', uid: 'uid-e' },
    ],
  });
  expect(write).toMatchObject({ kind: 'set', data: { viewerUids: ['uid-b'] } });
  expect(write.kind === 'set' && write.data).not.toHaveProperty('viewerEmails');
  expect(order.viewerUids).toEqual(['old-uid']);
});

it('snapshots current participant names, initials and emails, and keeps a removed person’s name', () => {
  const order = {
    ...order1,
    people: { A: { name: 'Old A', initials: 'OA' }, C: { name: 'Removed C', initials: 'RC' } },
  };
  const [write] = saveOrderOps('u', order, 'A', {
    newBagId: (id) => id,
    existingBags: [],
    people: [
      { id: 'A', name: 'New A', initials: 'NA', email: 'a@example.com' },
      { id: 'B', name: 'B', initials: 'BB' },
      { id: 'D', name: 'D', initials: 'DD' },
      { id: 'other', name: 'Other', initials: 'O' },
    ],
  });
  expect(write.kind === 'set' && write.data.people).toEqual({
    A: { name: 'New A', initials: 'NA', email: 'a@example.com' },
    B: { name: 'B', initials: 'BB' },
    C: { name: 'Removed C', initials: 'RC' },
    D: { name: 'D', initials: 'DD' },
  });
});

it('rejects duplicate existing bags for one order item', () => {
  const newBagId = (id: string) => 'bag-' + id;
  const docs = applyOps(
    new Map(),
    saveOrderOps('u', order1, 'A', { newBagId, existingBags: [] }),
    '2026-12-04T12:00:00Z',
  );
  const bag = docs.get('users/u/bags/bag-X') as unknown as Bag;
  expect(() =>
    saveOrderOps('u', order1, 'A', {
      newBagId,
      existingBags: [bag, { ...bag, id: 'duplicate-x' }],
    }),
  ).toThrow(SplitError);
});

describe('sellers and order status', () => {
  const newBagId = (id: string) => 'bag-' + id;
  const nowIso = '2026-12-04T12:00:00Z';
  const xPath = 'users/u/bags/bag-X';
  const yPath = 'users/u/bags/bag-Y';
  const ordered: Order = { ...order1, seller: 'Roastful', status: 'ordered' };

  it('saves Order 1 as Ordered with two in-transit bags from the seller', () => {
    const ops = saveOrderOps('u', ordered, 'A', { newBagId, existingBags: [] });
    expect(ops).toHaveLength(3);
    const [x, y] = ops.slice(1).map((op) => (op.kind === 'set' ? op.data : null) as unknown as Bag);
    expect(x).toMatchObject({ distributor: 'Roastful', inTransit: true, costCents: 1100 });
    expect(y).toMatchObject({ distributor: 'Roastful', inTransit: true, costCents: 1268 });
    expect(x.purchased).toBe('2026-12');
  });

  it('uses the title as the distributor without a seller, and ignores a blank seller', () => {
    for (const seller of [undefined, '', '  ']) {
      const bags = myBags({ ...order1, seller }, 'A', { newBagId });
      expect(bags.map((bag) => bag.distributor)).toEqual([order1.title, order1.title]);
      expect(bags.some((bag) => 'inTransit' in bag)).toBe(false);
    }
    expect(myBags({ ...order1, seller: ' Roastful ' }, 'A', { newBagId })[0].distributor).toBe(
      'Roastful',
    );
  });

  it('counts a received order in the month it was received', () => {
    const received: Order = { ...order1, status: 'received', receivedOn: '2027-01-03' };
    const bags = myBags(received, 'A', { newBagId });
    expect(bags.map((bag) => bag.purchased)).toEqual(['2027-01', '2027-01']);
    expect(bags.some((bag) => 'inTransit' in bag)).toBe(false);
  });

  it('rejects a malformed seller, status, or received date', () => {
    expect(() => validateOrder({ ...order1, seller: 5 as unknown as string })).toThrow(SplitError);
    expect(() => validateOrder({ ...order1, status: 'lost' as unknown as 'ordered' })).toThrow(
      SplitError,
    );
    expect(() => validateOrder({ ...order1, receivedOn: '2027-02-30' })).toThrow(SplitError);
  });

  it('keeps roast date, peak fields, note, and usage when re-saved, and keeps transit state', () => {
    const created = applyOps(
      new Map(),
      saveOrderOps('u', ordered, 'A', { newBagId, existingBags: [] }),
      nowIso,
    );
    const edited = applyOps(
      created,
      [
        {
          kind: 'update',
          path: xPath,
          fields: { roastDate: '2026-12-01', peakFromDays: 5, pastPeakFromDays: 20, note: 'Nice' },
        },
      ],
      nowIso,
    );
    const existingBags = [edited.get(xPath), edited.get(yPath)] as unknown as Bag[];
    const ops = saveOrderOps('u', ordered, 'A', { newBagId, existingBags });
    // Nothing about distributor, purchased, or transit changed, so only order-derived fields write.
    expect(ops[1]).toEqual({
      kind: 'update',
      path: xPath,
      fields: {
        grams: 25,
        costCents: 1100,
        orderRef: { orderId: 'order-1', itemId: 'X' },
        name: x.name,
        roaster: x.roaster,
      },
    });
    expect(applyOps(edited, ops, nowIso).get(xPath)).toMatchObject({
      roastDate: '2026-12-01',
      peakFromDays: 5,
      pastPeakFromDays: 20,
      note: 'Nice',
      inTransit: true,
      distributor: 'Roastful',
    });
  });

  it('moves bags in and out of transit and follows the seller when the status is re-saved', () => {
    const created = applyOps(
      new Map(),
      saveOrderOps('u', ordered, 'A', { newBagId, existingBags: [] }),
      nowIso,
    );
    const bagsOf = (store: typeof created) =>
      [store.get(xPath), store.get(yPath)] as unknown as Bag[];
    const received: Order = {
      ...ordered,
      seller: 'Other',
      status: 'received',
      receivedOn: '2027-01-03',
    };
    const afterReceive = applyOps(
      created,
      saveOrderOps('u', received, 'A', { newBagId, existingBags: bagsOf(created) }),
      nowIso,
    );
    for (const bag of bagsOf(afterReceive)) {
      expect(bag).not.toHaveProperty('inTransit');
      expect(bag).toMatchObject({ purchased: '2027-01', distributor: 'Other' });
    }
    const afterOrdered = applyOps(
      afterReceive,
      saveOrderOps('u', ordered, 'A', { newBagId, existingBags: bagsOf(afterReceive) }),
      nowIso,
    );
    for (const bag of bagsOf(afterOrdered)) {
      expect(bag).toMatchObject({ inTransit: true, purchased: '2026-12', distributor: 'Roastful' });
    }
  });

  it('refuses to put a bag with usage back in transit', () => {
    const received: Order = { ...ordered, status: 'received', receivedOn: '2027-01-03' };
    const created = applyOps(
      new Map(),
      saveOrderOps('u', received, 'A', { newBagId, existingBags: [] }),
      nowIso,
    );
    const bag = created.get(xPath) as unknown as Bag;
    const used: Bag[] = [
      { ...bag, consumedG: 5 },
      { ...bag, consumedG: -5 },
      { ...bag, portions: { p: { grams: 5, consumedG: 0, frozenOn: '2027-01-04' } } },
      { ...bag, lastDoseG: 15 },
    ];
    for (const changed of used) {
      const existingBags = [changed, created.get(yPath) as unknown as Bag];
      expect(() => saveOrderOps('u', ordered, 'A', { newBagId, existingBags })).toThrow(SplitError);
    }
    const untouched = [bag, created.get(yPath) as unknown as Bag];
    expect(() =>
      saveOrderOps('u', ordered, 'A', { newBagId, existingBags: untouched }),
    ).not.toThrow();
  });
});
