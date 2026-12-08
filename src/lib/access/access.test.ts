import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../types.ts';
import { saveOrderOps } from '../splits/index.ts';
import { savePeopleOps } from '../writes/settings.ts';
import { peopleWithGrants } from './grants.ts';
import { paidOrder } from '../settle/settleFixtures.ts';
import { applyOps } from '../writes/apply.ts';
import {
  approveInviteOps,
  canReadOrder,
  claimInviteOps,
  createInviteOps,
  reopenInviteOps,
  revokeAccessOps,
  ruleAllowsOrderRead,
  viewerPersonId,
} from './index.ts';
import type { Invite, Order, Settings } from '../../types.ts';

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
])(
  'lists an order for %s in the client filter (viewerUids only, not the security rule)',
  (_description, viewer, allowed) => {
    expect(canReadOrder(order, viewer.uid)).toBe(allowed);
  },
);

it('ignores legacy viewer emails in the client listing filter', () => {
  const legacy = { ...order, viewerEmails: ['b@example.com'] };
  expect(canReadOrder(legacy, 'other')).toBe(false);
  const withoutViewerUids = { ...legacy } as Partial<typeof legacy>;
  delete withoutViewerUids.viewerUids;
  expect(canReadOrder(withoutViewerUids as typeof order, 'uid-b')).toBe(false);
  expect(canReadOrder(withoutViewerUids as typeof order, 'owner')).toBe(true);
});

describe('ruleAllowsOrderRead (mirrors isApprovedViewer in firestore.rules)', () => {
  const granted = { ...order, viewerGrants: ['1'] };
  const grants = { 'uid-b': { personId: 'b', revision: 1 } };

  it('always allows the owner', () => {
    expect(ruleAllowsOrderRead(order, 'owner', undefined)).toBe(true);
    expect(ruleAllowsOrderRead(order, 'owner', grants)).toBe(true);
  });

  it('allows a viewer whose current grant revision is listed on the order', () => {
    expect(ruleAllowsOrderRead(granted, 'uid-b', grants)).toBe(true);
  });

  it('denies a uid listed in viewerUids that has no grant', () => {
    expect(ruleAllowsOrderRead(granted, 'uid-b', {})).toBe(false);
    expect(ruleAllowsOrderRead(granted, 'uid-b', undefined)).toBe(false);
    expect(ruleAllowsOrderRead(granted, 'uid-c', grants)).toBe(false);
  });

  it('denies a grant that was revoked (removed from the settings map)', () => {
    expect(ruleAllowsOrderRead(granted, 'uid-b', { 'uid-x': grants['uid-b'] })).toBe(false);
  });

  it('denies when the grant revision is not listed on the order', () => {
    expect(ruleAllowsOrderRead(granted, 'uid-b', { 'uid-b': { personId: 'b', revision: 2 } })).toBe(
      false,
    );
  });

  it('denies an order still carrying the old revision after re-approval', () => {
    const reapproved = { 'uid-b': { personId: 'b', revision: 3 } };
    expect(ruleAllowsOrderRead({ ...order, viewerGrants: ['1'] }, 'uid-b', reapproved)).toBe(false);
    expect(ruleAllowsOrderRead({ ...order, viewerGrants: ['1', '3'] }, 'uid-b', reapproved)).toBe(
      true,
    );
  });

  it('denies a missing or non-array viewerGrants', () => {
    expect(ruleAllowsOrderRead(order, 'uid-b', grants)).toBe(false);
    const malformed = { ...order, viewerGrants: '1' as unknown as string[] };
    expect(ruleAllowsOrderRead(malformed, 'uid-b', grants)).toBe(false);
  });

  it('denies a signed-out reader and does not match inherited property names', () => {
    expect(ruleAllowsOrderRead(granted, '', grants)).toBe(false);
    expect(ruleAllowsOrderRead(granted, 'toString', grants)).toBe(false);
  });
});

it('grants, revokes, and re-grants read access that the rule check agrees with', () => {
  const now = '2026-12-05T12:00:00.000Z';
  const me = { id: 'me', name: 'Me', initials: 'ME' };
  const bee = { id: 'B', name: 'Bee', initials: 'BE' };
  const orderIds = ['O1', 'O2'];
  const code = 'ABCDEFGH1JK1';
  let store = new Map<string, Record<string, unknown>>([
    ['users/owner', { ...DEFAULT_SETTINGS, people: [me, bee], selfId: 'me' }],
    ...orderIds.map((id): [string, Record<string, unknown>] => [
      'orders/' + id,
      {
        ...paidOrder(id, '2026-12-04', ['me', 'B'], 80, [['me', 8000]]),
        ownerUid: 'owner',
        people: { me, B: bee },
      },
    ]),
  ]);
  const settings = () => peopleWithGrants(store.get('users/owner') as unknown as Settings);
  const orders = () => orderIds.map((id) => store.get('orders/' + id) as unknown as Order);
  const invite = () => store.get('invites/' + code) as unknown as Invite;
  const apply = (ops: Parameters<typeof applyOps>[1]) => (store = applyOps(store, ops, now));
  const readable = (uid: string) =>
    orders().map((order) => ruleAllowsOrderRead(order, uid, settings().grants));

  apply(createInviteOps('owner', 'Me', settings().people[1], code, now));
  apply(claimInviteOps(invite(), { uid: 'uid-b', email: 'bee@example.com' }));
  expect(readable('uid-b')).toEqual([false, false]);

  apply(approveInviteOps('owner', invite(), settings(), orders()));
  expect(settings().grants).toEqual({ 'uid-b': { personId: 'B', revision: 1 } });
  expect(readable('uid-b')).toEqual([true, true]);
  expect(readable('uid-other')).toEqual([false, false]);
  expect(readable('owner')).toEqual([true, true]);

  apply(revokeAccessOps('owner', settings().people[1], settings(), orders(), invite()));
  expect(settings().grants).toEqual({});
  expect(orders().map((order) => order.viewerUids)).toEqual([[], []]);
  expect(readable('uid-b')).toEqual([false, false]);

  apply(reopenInviteOps(invite()));
  apply(claimInviteOps(invite(), { uid: 'uid-b', email: 'bee@example.com' }));
  apply(approveInviteOps('owner', invite(), settings(), orders()));
  expect(settings().grants).toEqual({ 'uid-b': { personId: 'B', revision: 3 } });
  expect(orders().map((order) => order.viewerGrants)).toEqual([['3'], ['3']]);
  expect(readable('uid-b')).toEqual([true, true]);
  // The revision-1 grant no longer opens the re-approved orders.
  const stale = { 'uid-b': { personId: 'B', revision: 1 } };
  expect(orders().map((order) => ruleAllowsOrderRead(order, 'uid-b', stale))).toEqual([
    false,
    false,
  ]);
});

it('keeps both partners readable when two approvals are built from the same stale order', () => {
  const now = '2026-12-05T12:00:00.000Z';
  const me = { id: 'me', name: 'Me', initials: 'ME' };
  const bee = { id: 'B', name: 'Bee', initials: 'BE' };
  const cee = { id: 'C', name: 'Cee', initials: 'CE' };
  const codes = { B: 'ABCDEFGH1JK1', C: 'ABCDEFGH1JK2' };
  let store = new Map<string, Record<string, unknown>>([
    ['users/owner', { ...DEFAULT_SETTINGS, people: [me, bee, cee], selfId: 'me' }],
    [
      'orders/O1',
      {
        ...paidOrder('O1', '2026-12-04', ['me', 'B', 'C'], 80, [['me', 8000]]),
        ownerUid: 'owner',
        people: { me, B: bee, C: cee },
      },
    ],
  ]);
  const settings = () => peopleWithGrants(store.get('users/owner') as unknown as Settings);
  const order = () => store.get('orders/O1') as unknown as Order;
  const invite = (code: string) => store.get('invites/' + code) as unknown as Invite;
  const apply = (ops: Parameters<typeof applyOps>[1]) => (store = applyOps(store, ops, now));
  const people = settings().people;
  apply(createInviteOps('owner', 'Me', people[1], codes.B, now));
  apply(createInviteOps('owner', 'Me', people[2], codes.C, now));
  apply(claimInviteOps(invite(codes.B), { uid: 'uid-b', email: 'bee@example.com' }));
  apply(claimInviteOps(invite(codes.C), { uid: 'uid-c', email: 'cee@example.com' }));

  const staleOrder = order();
  apply(approveInviteOps('owner', invite(codes.B), settings(), [staleOrder]));
  // The settings listener has seen the first approval, but the order read has not.
  apply(approveInviteOps('owner', invite(codes.C), settings(), [staleOrder]));

  expect(settings().grants).toEqual({
    'uid-b': { personId: 'B', revision: 1 },
    'uid-c': { personId: 'C', revision: 2 },
  });
  expect(order().viewerUids).toEqual(['uid-b', 'uid-c']);
  expect(order().viewerGrants).toEqual(['1', '2']);
  expect(ruleAllowsOrderRead(order(), 'uid-b', settings().grants)).toBe(true);
  expect(ruleAllowsOrderRead(order(), 'uid-c', settings().grants)).toBe(true);
  expect(ruleAllowsOrderRead(order(), 'uid-other', settings().grants)).toBe(false);

  // Revoking one partner from a current snapshot leaves the other readable.
  apply(revokeAccessOps('owner', settings().people[1], settings(), [order()], invite(codes.B)));
  expect(order().viewerUids).toEqual(['uid-c']);
  expect(order().viewerGrants).toEqual(['2']);
  expect(ruleAllowsOrderRead(order(), 'uid-b', settings().grants)).toBe(false);
  expect(ruleAllowsOrderRead(order(), 'uid-c', settings().grants)).toBe(true);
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
