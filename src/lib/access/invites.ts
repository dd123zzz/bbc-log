import type { WriteOp } from '../../data/repo.ts';
import type { Invite, InviteStatus, Order, Person, Settings } from '../../types.ts';
import { MAX_BATCH_OPS } from '../writes/apply.ts';
import { arrayRemove, arrayUnion, deleteField } from '../writes/ops.ts';

export class AccessError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccessError';
  }
}

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function formatInviteCode(code: string): string {
  return [code.slice(0, 4), code.slice(4, 8), code.slice(8)].join('-');
}

export function newInviteCode(random: () => number): string {
  const code = Array.from({ length: 12 }, () => alphabet[Math.floor(random() * 32)]).join('');
  return formatInviteCode(code);
}

export function normalizeCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
}

export function isInviteCode(code: string): boolean {
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(code);
}

export function canClaim(invite: Invite, uid: string): boolean {
  return !!uid && invite.status === 'open' && invite.ownerUid !== uid;
}

const reopenable: readonly InviteStatus[] = ['claimed', 'rejected', 'revoked'];

export function canOwnerUpdate(before: Invite, after: Invite, uid: string): boolean {
  if (!uid || before.ownerUid !== uid || after.ownerUid !== uid) return false;
  const reopening = after.status === 'open' && reopenable.includes(before.status);
  const deciding =
    (before.status === 'claimed' && (after.status === 'approved' || after.status === 'rejected')) ||
    (before.status === 'approved' && after.status === 'revoked');
  if (!reopening && !deciding) return false;
  if (reopening && ('claimedUid' in after || 'claimedEmail' in after)) return false;
  const allowed = new Set(reopening ? ['status', 'claimedUid', 'claimedEmail'] : ['status']);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof Invite)[]);
  return [...keys].every((key) => allowed.has(key) || before[key] === after[key]);
}

function updateInvite(invite: Invite, fields: Record<string, unknown>): WriteOp {
  return { kind: 'update', path: 'invites/' + invite.code, fields };
}

export function createInviteOps(
  ownerUid: string,
  ownerName: string,
  person: Person,
  input: string,
  nowIso: string,
): WriteOp[] {
  if (person.uid) throw new AccessError('This person already has access.');
  const code = normalizeCode(input);
  if (!isInviteCode(code)) throw new AccessError('Enter a valid invite code.');
  const invite: Invite = {
    code,
    ownerUid,
    ownerName,
    personId: person.id,
    personName: person.name,
    status: 'open',
    createdAt: nowIso,
    v: 1,
  };
  return [{ kind: 'set', path: 'invites/' + code, data: { ...invite } }];
}

export function claimInviteOps(invite: Invite, me: { uid: string; email: string }): WriteOp[] {
  if (!canClaim(invite, me.uid)) throw new AccessError('This invite cannot be claimed.');
  return [
    updateInvite(invite, {
      status: 'claimed',
      claimedUid: me.uid,
      claimedEmail: me.email.trim().toLowerCase(),
    }),
  ];
}

function checkBatch(orders: Order[], otherOps: number): void {
  if (orders.length + otherOps > MAX_BATCH_OPS) {
    throw new AccessError('Too many orders to change access in one batch.');
  }
}

export function approveInviteOps(
  ownerUid: string,
  invite: Invite,
  settings: Settings,
  orders: readonly Order[],
): WriteOp[] {
  const { personId, claimedUid } = invite;
  if (
    invite.ownerUid !== ownerUid ||
    invite.status !== 'claimed' ||
    !claimedUid ||
    claimedUid === ownerUid
  ) {
    throw new AccessError('This invite cannot be approved.');
  }
  const person = settings.people.find(({ id }) => id === personId);
  if (!person || person.uid || person.id === settings.selfId) {
    throw new AccessError('This person cannot be linked to an account.');
  }
  if (settings.people.some(({ uid }) => uid === claimedUid)) {
    throw new AccessError('This account is already linked to another person.');
  }
  const affected = orders.filter(
    (order) => order.ownerUid === ownerUid && order.participants.includes(personId),
  );
  checkBatch(affected, 2);
  const people = settings.people.map((entry) =>
    entry.id === personId ? { ...entry, uid: claimedUid } : entry,
  );
  return [
    updateInvite(invite, { status: 'approved' }),
    { kind: 'set', path: 'users/' + ownerUid, merge: true, data: { people, v: 1 } },
    ...affected.map((order): WriteOp => ({
      kind: 'update',
      path: 'orders/' + order.id,
      fields: { viewerUids: arrayUnion(claimedUid), ['people.' + personId + '.uid']: claimedUid },
    })),
  ];
}

export function rejectInviteOps(invite: Invite): WriteOp[] {
  if (invite.status !== 'claimed') throw new AccessError('This invite cannot be rejected.');
  return [updateInvite(invite, { status: 'rejected' })];
}

export function reopenInviteOps(invite: Invite): WriteOp[] {
  if (!reopenable.includes(invite.status)) throw new AccessError('This invite cannot be reopened.');
  return [
    updateInvite(invite, {
      status: 'open',
      claimedUid: deleteField(),
      claimedEmail: deleteField(),
    }),
  ];
}

export function cancelInviteOps(invite: Invite): WriteOp[] {
  if (invite.status !== 'open') throw new AccessError('This invite cannot be canceled.');
  return [{ kind: 'delete', path: 'invites/' + invite.code }];
}

export function revokeAccessOps(
  ownerUid: string,
  person: Person,
  settings: Settings,
  orders: readonly Order[],
  invite?: Invite,
): WriteOp[] {
  const { id, uid } = person;
  if (!uid || !settings.people.some((entry) => entry.id === id && entry.uid === uid)) {
    throw new AccessError('This person has no access to revoke.');
  }
  if (
    invite &&
    (invite.ownerUid !== ownerUid ||
      invite.status !== 'approved' ||
      invite.personId !== id ||
      invite.claimedUid !== uid)
  ) {
    throw new AccessError('This invite cannot be revoked.');
  }
  const affected = orders.filter(
    (order) => order.ownerUid === ownerUid && order.viewerUids?.includes(uid),
  );
  checkBatch(affected, invite ? 2 : 1);
  const people = settings.people.map((entry) => {
    if (entry.id !== id) return entry;
    const unlinked = { ...entry };
    delete unlinked.uid;
    return unlinked;
  });
  return [
    { kind: 'set', path: 'users/' + ownerUid, merge: true, data: { people, v: 1 } },
    ...affected.map((order): WriteOp => ({
      kind: 'update',
      path: 'orders/' + order.id,
      fields: {
        viewerUids: arrayRemove(uid),
        ...(order.people?.[id]?.uid === uid ? { ['people.' + id + '.uid']: deleteField() } : {}),
      },
    })),
    ...(invite ? [updateInvite(invite, { status: 'revoked' })] : []),
  ];
}
