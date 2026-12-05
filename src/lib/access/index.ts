import type { Order } from '../../types.ts';

export function canReadOrder(
  order: Pick<Order, 'ownerUid' | 'viewerUids'>,
  viewerUid: string,
): boolean {
  return (
    order.ownerUid === viewerUid ||
    (Array.isArray(order.viewerUids) && order.viewerUids.includes(viewerUid))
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
