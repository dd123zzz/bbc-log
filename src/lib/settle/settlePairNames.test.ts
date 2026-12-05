import { expect, it } from 'vitest';
import { settlePairOps } from './index.ts';
import { o2, o3 } from './settleFixtures.ts';

it('uses display names in the pair overpayment error when provided', () => {
  expect(() =>
    settlePairOps([o2, o3], {
      a: 'C',
      b: 'A',
      at: '2026-12-04',
      newId: () => 'payment',
      amountCents: 2500,
      nameOf: (id) => ({ C: 'Casey', A: 'Me' })[id] ?? id,
    }),
  ).toThrow('Casey can pay Me at most $20.00 across open orders');
});
