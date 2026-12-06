import { expect, it } from 'vitest';
import { saveOrderOps } from '../splits/index.ts';
import { deletePaymentOps, recordPaymentOps, settlePairOps } from './index.ts';
import { paidOrder } from './settleFixtures.ts';

const base = paidOrder('December order', '2026-12-04', ['A', 'B'], 80, [['A', 8000]]);
const original = base.payments[0];
const payment = { ...original, from: 'B', to: 'A', id: 'new-payment', amountCents: 1 };
const withPayments = (count: number) => ({
  ...base,
  payments: Array.from({ length: count }, (_, i) => ({
    ...original,
    id: String(i),
    amountCents: i ? 1 : 8000,
  })),
});
const record = { a: 'B', b: 'A', at: base.date, newId: () => payment.id };

it('allows the 500th payment and refuses another for both direct payment and settlement', () => {
  expect(recordPaymentOps(withPayments(499), payment)).toHaveLength(1);
  expect(settlePairOps([withPayments(499)], record)).toHaveLength(1);
  expect(() => recordPaymentOps(withPayments(500), payment)).toThrow(
    /December order.*500 payments/,
  );
  const later = { ...base, id: 'later', date: '2026-12-05' };
  expect(() => settlePairOps([withPayments(500), later], record)).toThrow(
    /December order.*500 payments/,
  );
});

it('allows a deletion and order re-save at capacity, and refuses to save over capacity', () => {
  const order = withPayments(500);
  expect(deletePaymentOps(order, order.payments[0], order.payments)).toHaveLength(1);
  const options = { existingBags: [], newBagId: () => 'bag' };
  expect(saveOrderOps(order.ownerUid, order, 'A', options)).toHaveLength(2);
  expect(() => saveOrderOps(order.ownerUid, withPayments(501), 'A', options)).toThrow(
    /at most 500 payments/,
  );
});
