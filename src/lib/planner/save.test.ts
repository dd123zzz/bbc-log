import { expect, it } from 'vitest';
import { planToOrder } from './index.ts';
import { saveFirstPlannedOrderOps } from './save.ts';

it('returns settings, order, and shelf bag writes for the first planned order', () => {
  const order = planToOrder(
    {
      people: 1,
      coffees: [
        {
          id: 'coffee',
          name: 'Coffee P',
          roaster: 'Roaster',
          bagGrams: 125,
          bagPriceCents: 4000,
          desiredPerPersonG: 100,
        },
      ],
    },
    {
      id: 'plan',
      title: 'Plan',
      date: '2026-12-04',
      ownerUid: 'owner',
      participants: ['me'],
      newItemId: () => 'item',
    },
  );
  const people = [{ id: 'me', name: 'Me', initials: 'ME' }];
  const ops = saveFirstPlannedOrderOps('owner', order, 'me', people, {
    newBagId: () => 'bag',
    existingBags: [],
  });
  expect(ops).toMatchObject([
    {
      kind: 'set',
      path: 'users/owner',
      merge: true,
      data: { directory: { selfId: 'me', people, accessRevision: 0 }, v: 1 },
    },
    { kind: 'set', path: 'orders/plan', data: { title: 'Plan' } },
    {
      kind: 'set',
      path: 'users/owner/bags/bag',
      data: { grams: 125, costCents: 4000, orderRef: { orderId: 'plan', itemId: 'item' } },
    },
  ]);
});
