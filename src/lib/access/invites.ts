import type { WriteOp } from '../../data/repo.ts';
import type { Invite, Order, Person, Settings } from '../../types.ts';
import { MAX_BATCH_OPS } from '../writes/apply.ts';
import { arrayRemove, arrayUnion, deleteField } from '../writes/ops.ts';
import {
  hasApprovedGrant,
  hasBoundClaim,
  MAX_ORDER_VIEWERS,
  viewerLimitMessage,
} from './grants.ts';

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

function canReopen(invite: Invite): boolean {
  return (
    ['claimed', 'rejected', 'revoked'].includes(invite.status) ||
    (invite.status === 'approved' && !hasApprovedGrant(invite))
  );
}

export function canOwnerUpdate(before: Invite, after: Invite, uid: string): boolean {
  if (!uid || before.ownerUid !== uid || after.ownerUid !== uid) return false;
  let allowed = ['status'];
  if (after.status === 'open' && canReopen(before)) {
    allowed = ['status', 'claimedUid', 'claimedEmail', 'approvedRevision'];
    if ('claimedUid' in after || 'claimedEmail' in after || 'approvedRevision' in after)
      return false;
  } else if (before.status === 'claimed' && after.status === 'approved') {
    allowed = ['status', 'approvedRevision'];
    if (!hasApprovedGrant(after)) return false;
  } else if (
    !(before.status === 'claimed' && after.status === 'rejected') &&
    !(before.status === 'approved' && after.status === 'revoked')
  )
    return false;
  const keys = new Set([...Object.keys(before), ...Object.keys(after)] as (keyof Invite)[]);
  return [...keys].every((key) => allowed.includes(key) || before[key] === after[key]);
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
  const email = me.email.trim().toLowerCase();
  if (!email) throw new AccessError('Sign in with an email account to claim this invite.');
  return [
    updateInvite(invite, {
      status: 'claimed',
      claimedUid: me.uid,
      claimedEmail: email,
      claimVersion: (invite.claimVersion ?? 0) + 1,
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
    !hasBoundClaim(invite) ||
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
  const revision = (settings.accessRevision ?? 0) + 1;
  const grants = settings.grants ?? {};
  const grant = { personId, revision };
  return [
    updateInvite(invite, {
      status: 'approved',
      claimedUid,
      claimedEmail: invite.claimedEmail,
      claimVersion: invite.claimVersion,
      approvedRevision: revision,
    }),
    {
      kind: 'update',
      path: 'users/' + ownerUid,
      fields: {
        grants: { ...grants, [claimedUid]: grant },
        accessRevision: revision,
        accessInviteCode: invite.code,
      },
    },
    ...affected.map((order): WriteOp => {
      // arrayUnion (not whole arrays) so a stale local order cannot drop a viewer that another
      // approval just added. It can leave an old entry behind, which is inert: reads honor only the
      // owner's CURRENT grant revision and revisions never repeat. Revoke removes the entries it
      // finds. The 20-viewer rule limit applies to the stored array, so count what will be stored.
      if (new Set([...(order.viewerUids ?? []), claimedUid]).size > MAX_ORDER_VIEWERS) {
        throw new AccessError(viewerLimitMessage(order.title));
      }
      return {
        kind: 'update',
        path: 'orders/' + order.id,
        fields: {
          viewerUids: arrayUnion(claimedUid),
          viewerGrants: arrayUnion(String(revision)),
          ...(order.people?.[personId]
            ? { ['people.' + personId + '.uid']: claimedUid }
            : {
                ['people.' + personId]: {
                  name: person.name,
                  initials: person.initials,
                  uid: claimedUid,
                },
              }),
          // Writing back the old revision leaves it unchanged only if the order hasn't been edited.
          editRevision: order.editRevision ?? deleteField(),
        },
      };
    }),
  ];
}

export function rejectInviteOps(invite: Invite): WriteOp[] {
  if (invite.status !== 'claimed') throw new AccessError('This invite cannot be rejected.');
  return [updateInvite(invite, { status: 'rejected' })];
}

export function reopenInviteOps(invite: Invite): WriteOp[] {
  if (!canReopen(invite)) throw new AccessError('This invite cannot be reopened.');
  return [
    updateInvite(invite, {
      status: 'open',
      claimedUid: deleteField(),
      claimedEmail: deleteField(),
      approvedRevision: deleteField(),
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
  invite: Invite,
): WriteOp[] {
  const { id, uid } = person;
  const grant = uid && settings.grants?.[uid];
  if (!uid || !grant || grant.personId !== id) {
    throw new AccessError('This person has no access to revoke.');
  }
  if (
    invite.ownerUid !== ownerUid ||
    !hasApprovedGrant(invite) ||
    invite.personId !== id ||
    invite.claimedUid !== uid ||
    invite.approvedRevision !== grant.revision
  ) {
    throw new AccessError('This invite cannot be revoked.');
  }
  const grantKey = String(grant.revision);
  const affected = orders.filter(
    (order) => order.ownerUid === ownerUid && order.viewerGrants?.includes(grantKey),
  );
  checkBatch(affected, 2);
  const grants = { ...settings.grants };
  delete grants[uid];
  return [
    updateInvite(invite, { status: 'revoked', approvedRevision: grant.revision }),
    {
      kind: 'update',
      path: 'users/' + ownerUid,
      fields: {
        grants,
        accessRevision: (settings.accessRevision ?? 0) + 1,
        accessInviteCode: invite.code,
      },
    },
    ...affected.map((order): WriteOp => ({
      kind: 'update',
      path: 'orders/' + order.id,
      fields: {
        viewerUids: arrayRemove(uid),
        viewerGrants: arrayRemove(grantKey),
        ...(order.people?.[id]?.uid === uid ? { ['people.' + id + '.uid']: deleteField() } : {}),
      },
    })),
  ];
}
