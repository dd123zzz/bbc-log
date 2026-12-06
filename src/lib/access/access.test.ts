import { expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../types.ts';
import { saveOrderOps } from '../splits/index.ts';
import { savePeopleOps } from '../writes/settings.ts';
import { peopleWithGrants } from './grants.ts';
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

it('writes a distinct viewer limit per order and permits removing a viewer at capacity', () => {
  const people = Array.from({ length: 22 }, (_, i) => ({
    id: 'person-' + i,
    name: 'Person ' + i,
    initials: 'P',
    uid: 'uid-' + i,
  }));
  const candidate = {
    ...order,
    items: [],
    payments: [],
    alloc: {},
    participants: people.map(({ id }) => id),
  };
  const options = { people, existingBags: [], newBagId: () => 'bag' };
  expect(() => saveOrderOps(order.ownerUid, candidate, people[0].id, options)).toThrow(
    /at most 20 approved viewers/,
  );

  const duplicate = [...people.slice(0, -1), { ...people[21], uid: people[20].uid }];
  const ops = saveOrderOps(order.ownerUid, candidate, people[0].id, {
    ...options,
    people: duplicate,
  });
  expect(ops[0]).toMatchObject({ data: { viewerUids: people.slice(1, 21).map(({ uid }) => uid) } });

  const fewer = { ...candidate, participants: candidate.participants.slice(0, 21) };
  expect(saveOrderOps(order.ownerUid, fewer, people[0].id, options)).toHaveLength(1);
});

it('uses a current access revision on both new and edited orders and drops stale contact UIDs', () => {
  const { a, b } = order.people;
  const people = [
    { ...a, id: 'a' },
    { ...b, id: 'b' },
  ];
  const before = { accessRevision: 1, grants: { 'uid-b': { personId: 'b', revision: 1 } } };
  const after = { accessRevision: 2, grants: {} };
  const options = { people, existingBags: [], newBagId: () => 'bag' };
  expect(saveOrderOps(order.ownerUid, order, 'a', { ...options, access: before })[0]).toMatchObject(
    {
      data: { accessRevision: 1, editRevision: 1, viewerUids: ['uid-b'], viewerGrants: ['1'] },
    },
  );
  const staleEdit = { ...order, editRevision: 3 };
  const queued = saveOrderOps(order.ownerUid, staleEdit, 'a', { ...options, access: before })[0];
  expect(queued).toMatchObject({
    data: { accessRevision: 1, editRevision: 4, viewerGrants: ['1'] },
  });
  const current = saveOrderOps(order.ownerUid, staleEdit, 'a', { ...options, access: after })[0];
  expect(current).toMatchObject({
    data: { accessRevision: 2, editRevision: 4, viewerUids: [], viewerGrants: [] },
  });
  if (current.kind !== 'set') throw new Error('Expected a full order save');
  expect(current.data.people).not.toHaveProperty('b.uid');
  const oldPeople = savePeopleOps(order.ownerUid, people, 'a', 1)[0];
  expect(oldPeople).toMatchObject({ data: { directory: { accessRevision: 1 } } });
  const directory = peopleWithGrants({ ...DEFAULT_SETTINGS, people, ...after });
  expect(directory.people[1]).not.toHaveProperty('uid');
});
