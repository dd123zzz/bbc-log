import type { Order, OrderItem } from '../../types.ts';
import { equalAlloc } from '../splits/index.ts';

export const stage4People = ['A', 'B', 'C', 'D'];

export function paidOrder(
  id: string,
  date: string,
  participants: string[],
  grams: number,
  sellers: [string, number][],
): Order {
  const item: OrderItem = {
    id: 'coffee',
    name: 'Coffee',
    roaster: 'Test Roaster',
    bagGrams: grams,
    qty: 1,
    unitPrice: sellers.reduce((sum, [, cents]) => sum + cents, 0) / 100,
  };
  return {
    id,
    date,
    title: id,
    ownerUid: 'demo',
    viewerEmails: [],
    v: 1,
    currency: 'USD',
    fxRate: 1,
    tariffPct: 0,
    items: [item],
    extras: [],
    participants,
    alloc: { coffee: equalAlloc(item, participants) },
    payments: sellers.map(([from, amountCents], index) => ({
      id: 'seller-' + index,
      from,
      to: 'seller',
      amountCents,
      at: date,
    })),
  };
}

export const o1 = paidOrder('O1', '2026-11-01', stage4People, 100, [
  ['A', 6000],
  ['B', 4000],
]);
export const o2 = paidOrder('O2', '2026-11-10', ['A', 'C'], 20, [['A', 2000]]);
export const o3 = paidOrder('O3', '2026-11-20', ['A', 'C'], 20, [['A', 2000]]);
export const o4 = paidOrder('O4', '2026-11-05', ['A', 'B'], 20, [['B', 4000]]);
export const o5 = paidOrder('O5', '2026-11-06', ['B', 'D'], 20, [['D', 4000]]);
export const o6 = paidOrder('O6', '2026-11-07', ['A', 'B'], 20, [['B', 2000]]);
export const o7 = paidOrder('O7', '2026-11-08', ['A', 'B'], 20, [['A', 2000]]);
