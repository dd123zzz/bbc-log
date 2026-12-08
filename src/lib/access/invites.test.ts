import { expect, it } from 'vitest';
import type { Invite, InviteStatus, Order, Settings } from '../../types.ts';
import { DEFAULT_SETTINGS } from '../../types.ts';
import { paidOrder } from '../settle/settleFixtures.ts';
import { peopleWithGrants } from './grants.ts';
import { applyOps } from '../writes/apply.ts';
import {
  AccessError,
  approveInviteOps,
  canClaim,
  canOwnerUpdate,
  claimInviteOps,
  createInviteOps,
  newInviteCode,
  normalizeCode,
  rejectInviteOps,
  reopenInviteOps,
  revokeAccessOps,
} from './index.ts';

const now = '2026-12-05T12:00:00.000Z';
const ownerUid = 'owner';
const me = { id: 'me', name: 'Me', initials: 'ME' };
const b = { id: 'B', name: 'B', initials: 'B' };
const c = { id: 'C', name: 'C', initials: 'C' };
const settings: Settings = { ...DEFAULT_SETTINGS, people: [me, b, c], selfId: me.id };
const open: Invite = {
  code: 'ABCDEFGH1JK1',
  ownerUid,
  ownerName: 'Daniel',
  personId: b.id,
  personName: b.name,
  status: 'open',
  createdAt: now,
  v: 1,
};
const claimed: Invite = {
  ...open,
  status: 'claimed',
  claimedUid: 'uid-b',
  claimedEmail: 'b@example.com',
  claimVersion: 1,
};
const approved: Invite = { ...claimed, status: 'approved', approvedRevision: 1 };
const o1: Order = {
  ...paidOrder('O1', '2026-12-04', ['me', 'B'], 80, [['me', 8000]]),
  ownerUid,
  people: { me, B: b },
};
const o2: Order = {
  ...paidOrder('O2', '2026-12-05', ['me', 'B', 'C'], 80, [['me', 8000]]),
  ownerUid,
  people: { me, B: b, C: c },
};

it('generates 12 Crockford characters from a seeded source and formats them in groups of four', () => {
  let seed = 13;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const code = newInviteCode(random);
  expect(code).toMatch(/^(?:[0-9A-HJKMNP-TV-Z]{4}-){2}[0-9A-HJKMNP-TV-Z]{4}$/);
  expect(normalizeCode(code)).toHaveLength(12);
  expect(normalizeCode(' abcd-efgh-ijkl ')).toBe('ABCDEFGH1JK1');
  expect(normalizeCode(' o i l ')).toBe('011');
});

it('creates an open invite and records the claim email for display', () => {
  expect(createInviteOps(ownerUid, 'Daniel', b, ' ABCD-EFGH-IJKL ', now)).toEqual([
    { kind: 'set', path: 'invites/' + open.code, data: open },
  ]);
  expect(() => createInviteOps(ownerUid, 'Daniel', { ...b, uid: 'uid-b' }, open.code, now)).toThrow(
    AccessError,
  );
  expect(claimInviteOps(open, { uid: 'uid-b', email: 'B@Example.COM' })).toEqual([
    {
      kind: 'update',
      path: 'invites/' + open.code,
      fields: {
        status: 'claimed',
        claimedUid: 'uid-b',
        claimedEmail: 'b@example.com',
        claimVersion: 1,
      },
    },
  ]);
});

it('rejects a claim on an approved invite and a claim by the owner', () => {
  expect(() => claimInviteOps(approved, { uid: 'uid-b', email: 'b@example.com' })).toThrow(
    AccessError,
  );
  expect(() => claimInviteOps(open, { uid: ownerUid, email: 'me@example.com' })).toThrow(
    AccessError,
  );
});

it.each<InviteStatus>(['open', 'claimed', 'approved', 'rejected', 'revoked'])(
  'allows partners to claim only an open invite (%s)',
  (status) => {
    expect(canClaim({ ...open, status }, 'uid-b')).toBe(status === 'open');
    expect(canClaim({ ...open, status }, ownerUid)).toBe(false);
  },
);

it('guards owner transitions and preserves the identity of the claimant', () => {
  expect(canOwnerUpdate(claimed, approved, ownerUid)).toBe(true);
  expect(canOwnerUpdate(claimed, approved, 'uid-b')).toBe(false);
  expect(canOwnerUpdate(open, approved, ownerUid)).toBe(false);
  expect(canOwnerUpdate(claimed, { ...approved, ownerUid: 'another-owner' }, ownerUid)).toBe(false);
  expect(canOwnerUpdate(claimed, { ...approved, claimedUid: 'another-uid' }, ownerUid)).toBe(false);
  expect(canOwnerUpdate(claimed, { ...claimed, status: 'open' }, ownerUid)).toBe(false);
  expect(canOwnerUpdate(claimed, { ...open, claimVersion: 1 }, ownerUid)).toBe(true);
  expect(canOwnerUpdate(approved, open, ownerUid)).toBe(false);
});

it('rejects and reopens a claim with one update each and removes the claim fields', () => {
  const path = 'invites/' + open.code;
  const store = new Map([[path, { ...claimed }]]);
  const rejected = applyOps(store, rejectInviteOps(claimed), now);
  expect(rejected.get(path)).toMatchObject({ status: 'rejected', claimedUid: 'uid-b' });
  const reopened = applyOps(rejected, reopenInviteOps({ ...claimed, status: 'rejected' }), now);
  expect(reopened.get(path)).toEqual({ ...open, claimVersion: 1 });
});

it('approves and revokes B in exactly four ops each', () => {
  const path = 'invites/' + claimed.code;
  const initial = new Map<string, Record<string, unknown>>([
    [path, { ...claimed }],
    ['users/owner', { ...settings }],
    ['orders/O1', { ...o1 }],
    ['orders/O2', { ...o2 }],
  ]);
  const grant = approveInviteOps(ownerUid, claimed, settings, [o1, o2]);
  expect(grant.map(({ kind, path }) => [kind, path])).toEqual([
    ['update', 'invites/' + claimed.code],
    ['update', 'users/owner'],
    ['update', 'orders/O1'],
    ['update', 'orders/O2'],
  ]);
  const withAccess = applyOps(initial, grant, now);
  const linkedSettings = peopleWithGrants(withAccess.get('users/owner') as unknown as Settings);
  const linkedPerson = linkedSettings.people[1];
  const linkedOrders = ['orders/O1', 'orders/O2'].map(
    (path) => withAccess.get(path) as unknown as Order,
  );
  expect(withAccess.get(path)?.status).toBe('approved');
  expect(linkedPerson).toEqual({ ...b, uid: 'uid-b' });
  for (const order of linkedOrders) {
    expect(order.viewerUids).toContain('uid-b');
    expect(order.viewerGrants).toEqual(['1']);
    expect(order.people?.B.uid).toBe('uid-b');
  }

  const revoke = revokeAccessOps(ownerUid, linkedPerson, linkedSettings, linkedOrders, approved);
  expect(revoke).toHaveLength(4);
  const withoutAccess = applyOps(withAccess, revoke, now);
  expect(withoutAccess.get('orders/O1')).toMatchObject({ viewerUids: [], people: { B: b } });
  expect(withoutAccess.get('orders/O2')).toMatchObject({ viewerUids: [], people: { B: b } });
  expect(withoutAccess.get('users/owner')).toMatchObject({
    people: settings.people,
    grants: {},
    accessRevision: 2,
  });
  expect(withoutAccess.get(path)?.status).toBe('revoked');
});

it('allows 500 operations and rejects an oversized approval batch', () => {
  const orders = Array.from({ length: 499 }, (_, i) => ({ ...o1, id: 'order-' + i }));
  expect(approveInviteOps(ownerUid, claimed, settings, orders.slice(1))).toHaveLength(500);
  expect(() => approveInviteOps(ownerUid, claimed, settings, orders)).toThrow(AccessError);
  expect(() => approveInviteOps(ownerUid, approved, settings, [o1])).toThrow(AccessError);
});

it('requires a new bound claim after reopening an old claimed or approved invite', () => {
  const legacy = { ...claimed };
  delete legacy.claimVersion;
  expect(() => approveInviteOps(ownerUid, legacy, settings, [o1])).toThrow(AccessError);
  expect(
    canOwnerUpdate(legacy, { ...legacy, status: 'approved', approvedRevision: 1 }, ownerUid),
  ).toBe(false);
  const oldApproved: Invite = { ...legacy, status: 'approved' };
  expect(canOwnerUpdate(oldApproved, open, ownerUid)).toBe(true);

  const path = 'invites/' + open.code;
  const reopened = applyOps(
    new Map([[path, claimed as unknown as Record<string, unknown>]]),
    reopenInviteOps(claimed),
    now,
  );
  const newClaim = applyOps(
    reopened,
    claimInviteOps(reopened.get(path) as unknown as Invite, {
      uid: 'uid-c',
      email: '  C@Example.COM ',
    }),
    now,
  );
  expect(newClaim.get(path)).toMatchObject({
    claimVersion: 2,
    claimedUid: 'uid-c',
    claimedEmail: 'c@example.com',
  });
  expect(() => claimInviteOps(open, { uid: 'uid-c', email: ' ' })).toThrow('Sign in with an email');
  expect(approveInviteOps(ownerUid, claimed, settings, [o1])[0]).toMatchObject({
    fields: { claimedUid: 'uid-b', claimedEmail: 'b@example.com', claimVersion: 1 },
  });
});

it('allows the twentieth approved viewer, blocks the twenty-first, and permits revocation at capacity', () => {
  const grants = Object.fromEntries(
    Array.from({ length: 19 }, (_, index) => [
      'viewer-' + index,
      { personId: 'person-' + index, revision: index + 1 },
    ]),
  );
  const order = {
    ...o1,
    viewerUids: Object.keys(grants),
    viewerGrants: Object.values(grants).map(({ revision }) => String(revision)),
  };
  const preApproval = { ...settings, grants, accessRevision: 19 };
  const allowed = approveInviteOps(ownerUid, claimed, preApproval, [order]);
  expect(allowed[2]).toMatchObject({
    fields: {
      viewerUids: { __op: 'arrayUnion', items: ['uid-b'] },
      viewerGrants: { __op: 'arrayUnion', items: ['20'] },
    },
  });

  const full = {
    ...order,
    viewerUids: [...order.viewerUids, 'already-linked'],
    viewerGrants: [...order.viewerGrants, '20'],
  };
  const fullSettings = {
    ...preApproval,
    accessRevision: 20,
    grants: {
      ...grants,
      'already-linked': { personId: 'someone', revision: 20 },
    },
  };
  expect(() => approveInviteOps(ownerUid, claimed, fullSettings, [full])).toThrow(
    /at most 20 approved viewers/,
  );

  const linked = { ...b, uid: 'uid-b' };
  const approvedAtCapacity = { ...approved, approvedRevision: 20 };
  const activeAtCapacity = {
    ...fullSettings,
    grants: {
      ...grants,
      'uid-b': { personId: b.id, revision: 20 },
    },
  };
  const withB = { ...full, viewerUids: [...order.viewerUids, 'uid-b'] };
  expect(
    revokeAccessOps(ownerUid, linked, activeAtCapacity, [withB], approvedAtCapacity),
  ).toHaveLength(3);
  expect(() =>
    revokeAccessOps(
      ownerUid,
      linked,
      activeAtCapacity,
      Array.from({ length: 499 }, (_, id) => ({ ...withB, id: String(id) })),
      approvedAtCapacity,
    ),
  ).toThrow('Too many orders');
});
