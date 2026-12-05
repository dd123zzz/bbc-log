import { describe, expect, it } from 'vitest';
import type { Order, OrderItem, Payment } from '../orders/types.ts';
import { equalAlloc } from '../splits/index.ts';
import { applyOps } from '../writes/apply.ts';
import { orderNets, recordPaymentOps, settleUp, totalNets } from './index.ts';

const date = '2026-12-04';
const nowIso = '2026-12-04T12:00:00Z';
const people = ['A', 'B', 'C', 'D'];

function payment(id: string, from: string, to: string, amountCents: number): Payment {
  return { id, from, to, amountCents, at: date };
}

function makeOrder(
  id: string,
  participants: string[],
  totalCents: number,
  payments: Payment[],
): Order {
  const item: OrderItem = {
    id: 'coffee',
    roaster: 'Test Roaster',
    name: 'Coffee',
    bagGrams: 100,
    qty: 1,
    unitPrice: totalCents / 100,
  };
  return {
    id,
    ownerUid: 'u',
    viewerEmails: [],
    title: 'Coffee order',
    date,
    currency: 'USD',
    fxRate: 1,
    tariffPct: 0,
    items: [item],
    extras: [],
    participants,
    alloc: { [item.id]: equalAlloc(item, participants) },
    payments,
    v: 1,
  };
}

const twoPayers = makeOrder('two-payers', people, 10000, [
  payment('a-paid', 'A', 'seller', 6000),
  payment('b-paid', 'B', 'seller', 4000),
]);
const repayment = payment('c-repaid', 'C', 'A', 2500);

describe('settle', () => {
  it('matches the two-payer proof and rematches after each transfer', () => {
    const nets = orderNets(twoPayers);
    expect(nets).toEqual({ A: 3500, B: 1500, C: -2500, D: -2500 });
    expect(Object.values(nets).reduce((sum, net) => sum + net, 0)).toBe(0);
    expect(new Set(settleUp(nets, people))).toEqual(
      new Set([
        { from: 'C', to: 'A', amountCents: 2500 },
        { from: 'D', to: 'B', amountCents: 1500 },
        { from: 'D', to: 'A', amountCents: 1000 },
      ]),
    );
  });

  it('counts a repayment positively for the sender and negatively for the receiver', () => {
    const order = { ...twoPayers, payments: [...twoPayers.payments, repayment] };
    expect(orderNets(order)).toEqual({ A: 1000, B: 1500, C: 0, D: -2500 });
  });

  it('cancels a balance across orders with different participants', () => {
    const first = makeOrder('first', ['A', 'B'], 4000, [payment('b', 'B', 'seller', 4000)]);
    const second = makeOrder('second', ['B', 'D'], 4000, [payment('d', 'D', 'seller', 4000)]);
    expect(orderNets(first).B).toBe(2000);
    expect(orderNets(second).B).toBe(-2000);
    const totals = totalNets([first, second]);
    expect(totals).toEqual({ A: -2000, B: 0, D: 2000 });
    expect(settleUp(totals, people)).toEqual([{ from: 'A', to: 'D', amountCents: 2000 }]);
  });

  it('breaks debtor and creditor ties using the supplied order', () => {
    const nets = { D: -500, C: -500, B: 500, A: 500 };
    expect(settleUp(nets, people)).toEqual([
      { from: 'C', to: 'A', amountCents: 500 },
      { from: 'D', to: 'B', amountCents: 500 },
    ]);
    expect(nets).toEqual({ D: -500, C: -500, B: 500, A: 500 });
  });

  it('records a payment with one arrayUnion update and safely retries it', () => {
    const path = 'orders/two-payers';
    const ops = recordPaymentOps(twoPayers, repayment);
    expect(ops).toEqual([
      { kind: 'update', path, fields: { payments: { __op: 'arrayUnion', items: [repayment] } } },
    ]);
    const initial = new Map([[path, { ...twoPayers }]]);
    const after = applyOps(initial, ops, nowIso);
    expect(after.get(path)?.payments).toEqual([...twoPayers.payments, repayment]);
    expect(applyOps(after, ops, nowIso)).toEqual(after);
  });

  it('settles every balance in 200 seeded orders with random payments', () => {
    let state = 0x1b9e47d5;
    function random(max: number): number {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * max);
    }

    for (let trial = 0; trial < 200; trial++) {
      const participants = Array.from({ length: 2 + random(7) }, (_, index) => `p${index}`);
      const totalCents = 1 + random(50000);
      let remaining = totalCents;
      const sellerPayments = participants.map((person, index) => {
        const amount = index === participants.length - 1 ? remaining : random(remaining + 1);
        remaining -= amount;
        return payment(`seller-${index}`, person, 'seller', amount);
      });
      const repayments = Array.from({ length: random(5) }, (_, index) => {
        const from = random(participants.length);
        const to = (from + 1 + random(participants.length - 1)) % participants.length;
        return payment(
          `repay-${index}`,
          participants[from],
          participants[to],
          1 + random(totalCents),
        );
      });
      const order = makeOrder(`order-${trial}`, participants, totalCents, [
        ...sellerPayments,
        ...repayments,
      ]);
      const nets = orderNets(order);
      expect(Object.values(nets).reduce((sum, net) => sum + net, 0)).toBe(0);
      const transfers = settleUp(nets, participants);
      expect(transfers.every((transfer) => transfer.amountCents > 0)).toBe(true);
      const settled = {
        ...order,
        payments: [
          ...order.payments,
          ...transfers.map(({ from, to, amountCents }, index) =>
            payment(`settle-${index}`, from, to, amountCents),
          ),
        ],
      };
      expect(orderNets(settled)).toEqual(
        Object.fromEntries(participants.map((person) => [person, 0])),
      );
    }
  });
});

describe('payment validation', () => {
  it.each([
    ['a payment to the sender', { to: 'C' }],
    ['fractional cents', { amountCents: 15.5 }],
    ['zero cents', { amountCents: 0 }],
    ['negative cents', { amountCents: -1 }],
    ['an unknown sender', { from: 'E' }],
    ['an unknown recipient', { to: 'E' }],
  ])('rejects %s', (_label, fields) => {
    expect(() => recordPaymentOps(twoPayers, { ...repayment, ...fields })).toThrow(RangeError);
  });

  it('accepts the seller as recipient', () => {
    expect(recordPaymentOps(twoPayers, { ...repayment, to: 'seller' })).toHaveLength(1);
  });
});
