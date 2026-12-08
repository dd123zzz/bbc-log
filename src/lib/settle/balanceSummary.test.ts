import { expect, it } from 'vitest';
import type { Order } from '../../types.ts';
import { balanceAmountsFor, sharedOrderBalances, sumBalanceAmounts } from './balanceSummary.ts';
import { paidOrder } from './settleFixtures.ts';

const names = {
  o: { name: 'Daniel', initials: 'D' },
  d: { name: 'Me', initials: 'ME', uid: 'viewer' },
  x: { name: 'Xia', initials: 'X' },
};

function shared(order: Order, uid = 'owner-1'): Order {
  const people = Object.fromEntries(order.participants.map((id) => [id, names[id as 'o']]));
  return { ...order, ownerUid: uid, people };
}

const owners = new Map([['owner-1', 'Daniel Owner']]);

it('sums amounts and handles empty input', () => {
  expect(sumBalanceAmounts([])).toEqual({ owesCents: 0, owedCents: 0 });
  expect(
    sumBalanceAmounts([
      { owesCents: 100, owedCents: 5 },
      { owesCents: 50, owedCents: 7 },
    ]),
  ).toEqual({ owesCents: 150, owedCents: 12 });
  expect(sharedOrderBalances([], 'viewer', owners)).toEqual({
    groups: [],
    amounts: { owesCents: 0, owedCents: 0 },
    incomplete: false,
  });
});

it('returns zero amounts without a person or for a person with no net', () => {
  expect(balanceAmountsFor(undefined, { a: 5 }, [])).toEqual({ owesCents: 0, owedCents: 0 });
  expect(balanceAmountsFor('a', {}, [])).toEqual({ owesCents: 0, owedCents: 0 });
});

it('adds an unpaid-seller remainder to what the person owes or is owed', () => {
  expect(balanceAmountsFor('a', { a: -4000 }, [])).toEqual({ owesCents: 4000, owedCents: 0 });
  expect(balanceAmountsFor('a', { a: 2500 }, [])).toEqual({ owesCents: 0, owedCents: 2500 });
  const pairs = [{ from: 'a', to: 'b', amountCents: 1000, orders: [] }];
  expect(balanceAmountsFor('a', { a: -3000 }, pairs)).toEqual({ owesCents: 3000, owedCents: 0 });
});

it('reports a participant who both owes and is owed', () => {
  // d owes o 4000 for order A, and is owed 3000 each by o and x for order B.
  const a = shared(paidOrder('A', '2026-12-01', ['o', 'd'], 100, [['o', 8000]]));
  const b = shared(paidOrder('B', '2026-12-02', ['o', 'd', 'x'], 90, [['d', 9000]]));
  const result = sharedOrderBalances([b, a], 'viewer', owners);
  expect(result.incomplete).toBe(false);
  expect(result.groups).toHaveLength(1);
  const [group] = result.groups;
  expect(group.uid).toBe('owner-1');
  expect(group.amounts).toEqual({ owesCents: 1000, owedCents: 3000 });
  expect(result.amounts).toEqual(group.amounts);
  expect(group.rows.map(({ other, amountCents }) => [other, amountCents]).sort()).toEqual([
    ['Daniel', -1000],
    ['Xia', 3000],
  ]);
});

it('reports an unpaid seller as the viewer owing the remainder', () => {
  const order = shared({
    ...paidOrder('U', '2026-12-01', ['o', 'd'], 100, [['o', 8000]]),
    payments: [],
  });
  const result = sharedOrderBalances([order], 'viewer', owners);
  expect(result.incomplete).toBe(false);
  expect(result.groups[0].rows).toEqual([]);
  expect(result.amounts).toEqual({ owesCents: 4000, owedCents: 0 });
});

it('marks orders the viewer is not on as incomplete and excludes them', () => {
  const order = shared(paidOrder('A', '2026-12-01', ['o', 'x'], 100, [['o', 8000]]));
  const result = sharedOrderBalances([order], 'viewer', owners);
  expect(result).toEqual({
    groups: [],
    amounts: { owesCents: 0, owedCents: 0 },
    incomplete: true,
  });
});

it('marks an invalid order incomplete and keeps the valid ones', () => {
  const good = shared(paidOrder('A', '2026-12-01', ['o', 'd'], 100, [['o', 8000]]));
  const bad: Order = { ...good, id: 'bad', items: [], alloc: { missing: {} } };
  const result = sharedOrderBalances([bad, good], 'viewer', owners);
  expect(result.incomplete).toBe(true);
  expect(result.amounts).toEqual({ owesCents: 4000, owedCents: 0 });
});

it('marks orders without a date incomplete', () => {
  const good = shared(paidOrder('A', '2026-12-01', ['o', 'd'], 100, [['o', 8000]]));
  const undated = { ...good, id: 'undated', date: undefined } as unknown as Order;
  const result = sharedOrderBalances([undated, good], 'viewer', owners);
  expect(result.incomplete).toBe(true);
  expect(result.groups).toHaveLength(1);
});

it('falls back to "Order owner" when the owner has no name', () => {
  const order = shared(paidOrder('A', '2026-12-01', ['o', 'd'], 100, [['o', 8000]]));
  order.people = { ...order.people, o: { name: '', initials: '' } };
  const result = sharedOrderBalances([order], 'viewer', new Map());
  expect(result.groups[0].name).toBe('Order owner');
  expect(result.groups[0].rows[0].other).toBe('Order owner');
});

it('groups orders by owner and sums the groups', () => {
  const one = shared(paidOrder('A', '2026-12-01', ['o', 'd'], 100, [['o', 8000]]), 'owner-1');
  const two = shared(paidOrder('B', '2026-12-02', ['o', 'd'], 100, [['d', 6000]]), 'owner-2');
  const result = sharedOrderBalances(
    [two, one],
    'viewer',
    new Map([
      ['owner-1', 'First'],
      ['owner-2', 'Second'],
    ]),
  );
  expect(result.groups.map(({ uid }) => uid).sort()).toEqual(['owner-1', 'owner-2']);
  const byUid = Object.fromEntries(result.groups.map((group) => [group.uid, group]));
  expect(byUid['owner-1'].amounts).toEqual({ owesCents: 4000, owedCents: 0 });
  expect(byUid['owner-2'].amounts).toEqual({ owesCents: 0, owedCents: 3000 });
  expect(result.amounts).toEqual({ owesCents: 4000, owedCents: 3000 });
});
