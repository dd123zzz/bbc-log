import type { Invite, Settings } from '../../types.ts';

export const MAX_ORDER_VIEWERS = 20;

export function viewerLimitMessage(title?: string): string {
  const order = title ? '“' + title + '”' : 'This order';
  return (
    order +
    ' can have at most 20 approved viewers. Remove a viewer from the order or revoke someone’s access first.'
  );
}

export function hasBoundClaim(
  invite: Invite,
): invite is Invite & { claimVersion: number; claimedUid: string; claimedEmail: string } {
  return (invite.claimVersion ?? 0) > 0 && !!invite.claimedUid && !!invite.claimedEmail;
}

export function hasApprovedGrant(invite: Invite): invite is Invite & { approvedRevision: number } {
  return (
    invite.status === 'approved' && hasBoundClaim(invite) && (invite.approvedRevision ?? 0) > 0
  );
}

export function peopleWithGrants(settings: Settings): Settings {
  const grants = new Map(
    Object.entries(settings.grants ?? {}).map(([uid, grant]) => [grant.personId, uid]),
  );
  return {
    ...settings,
    selfId: settings.directory?.selfId ?? settings.selfId,
    people: (settings.directory?.people ?? settings.people).map((stored) => {
      const person = { ...stored };
      delete person.uid;
      const uid = grants.get(person.id);
      return uid ? { ...person, uid } : person;
    }),
  };
}
