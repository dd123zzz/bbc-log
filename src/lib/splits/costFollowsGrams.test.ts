import { expect, it } from 'vitest';
import { paidOrder } from '../settle/settleFixtures.ts';
import { personShares } from './index.ts';

it('splits 100 g three ways as 33.4/33.3/33.3 g and costs follow the grams', () => {
  const order = paidOrder('thirds', '2026-12-01', ['A', 'B', 'C'], 100, [['A', 10000]]);
  const shares = personShares(order);
  expect(['A', 'B', 'C'].map((id) => shares[id].grams)).toEqual([33.4, 33.3, 33.3]);
  expect(['A', 'B', 'C'].map((id) => shares[id].totalCents)).toEqual([3340, 3330, 3330]);
  const total = Object.values(shares).reduce((sum, share) => sum + share.totalCents, 0);
  expect(total).toBe(10000);
});
