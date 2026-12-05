import { expect, it } from 'vitest';
import { paidOrder } from '../settle/settleFixtures.ts';
import { canReadOrder, viewerPersonId } from './index.ts';

const order = {
  ...paidOrder('order', '2026-12-04', ['a', 'b'], 80, [['a', 8000]]),
  ownerUid: 'owner',
  viewerUids: ['uid-b'],
  people: {
    a: { name: 'A', initials: 'A' },
    b: { name: 'B', initials: 'B', email: 'b@example.com', uid: 'uid-b' },
  },
};

it.each([
  ['the owner', { uid: 'owner' }, true],
  ['a listed account', { uid: 'uid-b' }, true],
  ['an unlisted account with the same email', { uid: 'other', email: 'b@example.com' }, false],
])('checks whether %s can read an order', (_description, viewer, allowed) => {
  expect(canReadOrder(order, viewer.uid)).toBe(allowed);
});

it('ignores legacy viewer emails', () => {
  const legacy = { ...order, viewerEmails: ['b@example.com'] };
  expect(canReadOrder(legacy, 'other')).toBe(false);
  const withoutViewerUids = { ...legacy } as Partial<typeof legacy>;
  delete withoutViewerUids.viewerUids;
  expect(canReadOrder(withoutViewerUids as typeof order, 'uid-b')).toBe(false);
  expect(canReadOrder(withoutViewerUids as typeof order, 'owner')).toBe(true);
});

it('finds a participant by snapshot uid', () => {
  expect(viewerPersonId(order, 'uid-b')).toBe('b');
  expect(viewerPersonId(order, 'b@example.com')).toBeUndefined();
  expect(viewerPersonId({ ...order, people: undefined }, 'uid-b')).toBeUndefined();
});
