import { expect, it } from 'vitest';
import type { WriteOp } from '../../data/repo.ts';
import type { Order } from '../../types.ts';
import { applyOps } from '../writes/apply.ts';
import {
  deletePaymentOps,
  orderNets,
  orderPairDebts,
  pairBalances,
  pairCapacity,
  settlePairOps,
  totalNets,
} from './index.ts';
import { o1, o2, o3, o4, o5, o6, o7, paidOrder, stage4People } from './settleFixtures.ts';

const at = '2026-12-04';
const nowIso = at + 'T12:00:00Z';

function options(a: string, b: string) {
  let id = 0;
  return { a, b, at, newId: () => 'settlement-' + a + '-' + b + '-' + ++id };
}

function apply(orders: Order[], ops: WriteOp[]): Order[] {
  const docs = applyOps(
    new Map(orders.map((order) => ['orders/' + order.id, { ...order }])),
    ops,
    nowIso,
  );
  return [...docs.values()] as unknown as Order[];
}

const debt = (from: string, to: string, amountCents: number) => ({ from, to, amountCents });
const orderDebt = (order: Order, from: string, to: string, cents: number) => ({
  orderId: order.id,
  ...debt(from, to, cents),
});

function expectPayments(ops: WriteOp[], payments: ReturnType<typeof orderDebt>[]) {
  expect(ops).toHaveLength(payments.length);
  payments.forEach(({ orderId, ...transfer }, index) => {
    expect(ops[index]).toMatchObject({
      kind: 'update',
      path: 'orders/' + orderId,
      fields: { payments: { __op: 'arrayUnion', items: [{ ...transfer, at }] } },
    });
  });
}

it('assigns O1 pair debts deterministically and caps each direction at its own debt', () => {
  expect(orderPairDebts(o1)).toEqual([
    debt('C', 'A', 2500),
    debt('D', 'B', 1500),
    debt('D', 'A', 1000),
  ]);
  expect(pairCapacity(o1, 'C', 'A')).toBe(2500);
  expect(pairCapacity(o1, 'D', 'A')).toBe(1000);
  expect(pairCapacity(o2, 'C', 'A')).toBe(1000);
  expect(pairCapacity(o1, 'A', 'C')).toBe(0);
});

it('nets and sorts the three pair balances, with each order debt oldest first', () => {
  expect(pairBalances([o1, o2, o3], stage4People)).toEqual([
    {
      ...debt('C', 'A', 4500),
      orders: [
        orderDebt(o1, 'C', 'A', 2500),
        orderDebt(o2, 'C', 'A', 1000),
        orderDebt(o3, 'C', 'A', 1000),
      ],
    },
    { ...debt('D', 'B', 1500), orders: [orderDebt(o1, 'D', 'B', 1500)] },
    { ...debt('D', 'A', 1000), orders: [orderDebt(o1, 'D', 'A', 1000)] },
  ]);
});

it('settles C to A across O1, O2 and O3 in one batch', () => {
  const ops = settlePairOps([o3, o1, o2], options('C', 'A'));
  expectPayments(ops, [
    orderDebt(o1, 'C', 'A', 2500),
    orderDebt(o2, 'C', 'A', 1000),
    orderDebt(o3, 'C', 'A', 1000),
  ]);
  const settled = apply([o1, o2, o3], ops);
  expect(totalNets(settled).C).toBe(0);
  expect(settled.map(orderNets)).toEqual([
    { A: 1000, B: 1500, C: 0, D: -2500 },
    { A: 0, C: 0 },
    { A: 0, C: 0 },
  ]);
});

it('spreads a partial payment oldest first and gives the maximum for an overpayment', () => {
  expectPayments(settlePairOps([o2, o3], { ...options('C', 'A'), amountCents: 1500 }), [
    orderDebt(o2, 'C', 'A', 1000),
    orderDebt(o3, 'C', 'A', 500),
  ]);
  expect(() => settlePairOps([o2, o3], { ...options('C', 'A'), amountCents: 2500 })).toThrow(
    '$20.00',
  );
});

it('breaks date ties by order ID', () => {
  expectPayments(
    settlePairOps([{ ...o3, date: o2.date }, o2], { ...options('C', 'A'), amountCents: 1500 }),
    [orderDebt(o2, 'C', 'A', 1000), orderDebt(o3, 'C', 'A', 500)],
  );
});

it('suggests only A to B and B to D on a chain, yielding one op each', () => {
  const lists = [o4, o5];
  expect(pairBalances(lists, ['A', 'B', 'D'])).toEqual([
    { ...debt('A', 'B', 2000), orders: [orderDebt(o4, 'A', 'B', 2000)] },
    { ...debt('B', 'D', 2000), orders: [orderDebt(o5, 'B', 'D', 2000)] },
  ]);
  expectPayments(settlePairOps(lists, options('A', 'B')), [orderDebt(o4, 'A', 'B', 2000)]);
  expectPayments(settlePairOps(lists, options('B', 'D')), [orderDebt(o5, 'B', 'D', 2000)]);
  expect(() => settlePairOps(lists, options('A', 'D'))).toThrow(RangeError);
});

it('closes out both offsetting order debts and rejects partial amounts', () => {
  const lists = [o6, o7];
  const orderDebts = [orderDebt(o6, 'A', 'B', 1000), orderDebt(o7, 'B', 'A', 1000)];
  expect(pairBalances(lists, ['A', 'B'])).toEqual([{ ...debt('A', 'B', 0), orders: orderDebts }]);
  const ops = settlePairOps(lists, options('A', 'B'));
  expectPayments(ops, orderDebts);
  expect(apply(lists, ops).map(orderNets)).toEqual([
    { A: 0, B: 0 },
    { A: 0, B: 0 },
  ]);
  expect(() => settlePairOps(lists, { ...options('A', 'B'), amountCents: 500 })).toThrow(
    'Debts go both ways between these two; settle in full',
  );
});

it.each([0, -1, 1.5, Infinity])('rejects invalid amount %s', (amountCents) => {
  expect(() => settlePairOps([o2], { ...options('A', 'C'), amountCents })).toThrow(RangeError);
});

it('uses one arrayRemove and rejects a stale payment list', () => {
  const [payment] = o1.payments;
  expect(() => deletePaymentOps(o1, payment, [])).toThrow(
    new RangeError('payment already deleted'),
  );
  const ops = deletePaymentOps(o1, payment, o1.payments);
  expect(ops).toEqual([
    {
      kind: 'update',
      path: 'orders/O1',
      fields: { payments: { __op: 'arrayRemove', items: [payment] } },
    },
  ]);
  expect(apply([o1], ops)[0].payments).toEqual(o1.payments.slice(1));
});

it('settles every order in 200 seeded sets of 1 to 4 orders', () => {
  const people = [...stage4People, 'E', 'F', 'G', 'H'];
  let state = 0x1b9e47d5;
  function random(max: number): number {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * max);
  }
  let id = 0;
  const newId = () => 'random-payment-' + ++id;

  function expectSettled(orders: Order[]) {
    expect(orders.every((order) => Object.values(orderNets(order)).every((net) => net === 0))).toBe(
      true,
    );
    expect(pairBalances(orders, people)).toEqual([]);
  }

  for (let trial = 0; trial < 200; trial++) {
    const orders = Array.from({ length: 1 + random(4) }, (_, index) => {
      const participants = people.filter(() => random(2) === 1);
      if (participants.length === 0) participants.push(people[random(people.length)]);
      let remaining = 1 + random(10000);
      const sellers = participants
        .map((person, index): [string, number] => {
          const amount = index === participants.length - 1 ? remaining : random(remaining + 1);
          remaining -= amount;
          return [person, amount];
        })
        .filter(([, amount]) => amount > 0);
      return paidOrder('random-' + index, at, participants, participants.length * 10, sellers);
    });

    // A complete list of suggestions describes the debts on the snapshot that produced it.
    let settled = orders;
    for (const { from, to } of pairBalances(orders, people)) {
      settled = apply(settled, settlePairOps(orders, { a: from, b: to, at, newId }));
    }
    expectSettled(settled);

    // The live screen recalculates suggestions after each committed batch.
    let current = orders;
    let pairs = pairBalances(current, people);
    const open = (balances: typeof pairs) =>
      balances.flatMap((pair) => pair.orders).reduce((sum, debt) => sum + debt.amountCents, 0);
    while (pairs.length > 0) {
      const [{ from, to }] = pairs;
      const previous = open(pairs);
      current = apply(current, settlePairOps(current, { a: from, b: to, at, newId }));
      pairs = pairBalances(current, people);
      expect(open(pairs)).toBeLessThan(previous);
    }
    expectSettled(current);
  }
});
