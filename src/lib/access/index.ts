import type { Order } from '../../types.ts';

export function canReadOrder(
  order: Pick<Order, 'ownerUid' | 'viewerEmails'>,
  viewer: { uid: string; email: string | null; emailVerified: boolean },
): boolean {
  return (
    order.ownerUid === viewer.uid ||
    (viewer.emailVerified &&
      !!viewer.email &&
      Array.isArray(order.viewerEmails) &&
      order.viewerEmails.includes(viewer.email.toLowerCase()))
  );
}

export function viewerPersonId(order: Order, email: string | null): string | undefined {
  if (!email || !order.people) return undefined;
  const lower = email.toLowerCase();
  const people = order.people;
  return order.participants.find(
    (id) => Object.hasOwn(people, id) && people[id].email?.toLowerCase() === lower,
  );
}
