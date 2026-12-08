import type { Order, Settings } from '../../types.ts';

/**
 * Client-side listing filter only. It trusts `viewerUids`, which is a cached copy of access, so it
 * is NOT the security rule. See `ruleAllowsOrderRead` for what Firestore actually allows.
 */
export function canReadOrder(
  order: Pick<Order, 'ownerUid' | 'viewerUids'>,
  viewerUid: string,
): boolean {
  return (
    order.ownerUid === viewerUid ||
    (Array.isArray(order.viewerUids) && order.viewerUids.includes(viewerUid))
  );
}

/**
 * Mirrors the `get` read rule on `orders/{id}` in firestore.rules (`isOwner` or `isApprovedViewer`
 * with `hasViewerGrant`). Keep the two in sync. A partner is allowed only while the owner's settings
 * `grants` map holds their CURRENT grant and the order's `viewerGrants` lists that grant's
 * revision as a string. `viewerUids` plays no part. Only the owner can read their settings, so the
 * client cannot evaluate this for a partner. It exists so tests pin the rule's behavior.
 */
export function ruleAllowsOrderRead(
  order: Pick<Order, 'ownerUid' | 'viewerGrants'>,
  viewerUid: string,
  ownerGrants: Settings['grants'],
): boolean {
  if (!viewerUid) return false;
  if (order.ownerUid === viewerUid) return true;
  if (!ownerGrants || !Object.hasOwn(ownerGrants, viewerUid)) return false;
  const grant = ownerGrants[viewerUid];
  return (
    Array.isArray(order.viewerGrants) &&
    typeof grant?.revision === 'number' &&
    order.viewerGrants.includes(String(grant.revision))
  );
}

export function viewerPersonId(order: Order, viewerUid: string): string | undefined {
  if (!viewerUid || !order.people) return undefined;
  const people = order.people;
  return order.participants.find((id) => Object.hasOwn(people, id) && people[id].uid === viewerUid);
}

export {
  AccessError,
  approveInviteOps,
  canClaim,
  cancelInviteOps,
  canOwnerUpdate,
  claimInviteOps,
  createInviteOps,
  formatInviteCode,
  isInviteCode,
  newInviteCode,
  normalizeCode,
  rejectInviteOps,
  reopenInviteOps,
  revokeAccessOps,
} from './invites.ts';
