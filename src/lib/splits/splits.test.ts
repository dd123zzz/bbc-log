import { describe, expect, it } from 'vitest';
import type { Order, OrderItem } from '../orders/types.ts';
import { applyOps } from '../writes/apply.ts';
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
  viewerEmails: [],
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
      expect(() => saveOrderOps('u', invalid, 'A', { newBagId: () => 'never' })).toThrow(
        SplitError,
      );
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
    const ops = saveOrderOps('u', order1, 'A', opts);
    expect(ops).toEqual([
      { kind: 'set', path: 'orders/order-1', data: order1 },
      { kind: 'set', path: 'users/u/bags/bag-X', data: bags[0], merge: true },
      { kind: 'set', path: 'users/u/bags/bag-Y', data: bags[1], merge: true },
    ]);
    const store = applyOps(new Map(), ops, '2026-12-04T12:00:00Z');
    expect(store.get('orders/order-1')).toEqual(order1);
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
