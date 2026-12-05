import { expect, it } from 'vitest';
import { paidOrder } from '../settle/settleFixtures.ts';
import { canReadOrder, viewerPersonId } from './index.ts';

const order = {
  ...paidOrder('order', '2026-12-04', ['a', 'b'], 80, [['a', 8000]]),
  ownerUid: 'owner',
  viewerEmails: ['b@example.com'],
  people: {
    a: { name: 'A', initials: 'A' },
    b: { name: 'B', initials: 'B', email: 'b@example.com' },
  },
};

it.each([
  ['owner', { uid: 'owner', email: null, emailVerified: false }, true],
  ['listed and verified', { uid: 'partner', email: 'b@example.com', emailVerified: true }, true],
  [
    'listed with different casing',
    { uid: 'partner', email: 'B@Example.com', emailVerified: true },
    true,
  ],
  ['unverified', { uid: 'partner', email: 'b@example.com', emailVerified: false }, false],
  ['unlisted', { uid: 'partner', email: 'c@example.com', emailVerified: true }, false],
])('checks whether %s can read an order', (_description, viewer, allowed) => {
  expect(canReadOrder(order, viewer)).toBe(allowed);
});

it('finds a participant by case-insensitive snapshot email', () => {
  expect(viewerPersonId(order, 'B@Example.com')).toBe('b');
  expect(viewerPersonId(order, 'c@example.com')).toBeUndefined();
  expect(viewerPersonId({ ...order, people: undefined }, 'b@example.com')).toBeUndefined();
});
