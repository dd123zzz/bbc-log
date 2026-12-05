import { useMemo } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useCollection, useDoc } from '../data/RepoProvider.tsx';
import { canReadOrder } from '../lib/access/index.ts';
import type { Order } from '../types.ts';
import { useUid } from './useBags.ts';
import { useClaimedInvites } from './useInvites.ts';

export function useOrders() {
  const uid = useUid();
  const { data, loading, error } = useCollection<Order>('orders', [['ownerUid', '==', uid]]);
  const orders = useMemo(() => Object.values(data), [data]);
  return { orders, loading, error };
}

function useApprovedOwners() {
  const { data, loading, error } = useClaimedInvites();
  const owners = useMemo(
    () =>
      new Set(
        Object.values(data)
          .filter((invite) => invite.status === 'approved')
          .map((invite) => invite.ownerUid),
      ),
    [data],
  );
  return { owners, loading, error };
}

export function useOrder(id?: string) {
  const { user } = useAuth();
  const result = useDoc<Order>(id ? 'orders/' + id : null);
  const invited = useApprovedOwners();
  const order = result.data;
  const shared = !!order && order.ownerUid !== user?.uid;

  const data =
    order &&
    user &&
    canReadOrder(order, user.uid) &&
    (!shared || invited.owners.has(order.ownerUid))
      ? order
      : null;
  return {
    data,
    loading: result.loading || (shared && invited.loading),
    error: result.error ?? (shared ? invited.error : null),
  };
}

export function useSharedOrders() {
  const uid = useAuth().user?.uid;
  const { data, loading, error } = useCollection<Order>(
    uid ? 'orders' : null,
    uid ? [['viewerUids', 'array-contains', uid]] : undefined,
  );
  const invited = useApprovedOwners();
  const orders = useMemo(
    () =>
      uid
        ? Object.values(data).filter(
            (order) =>
              order.ownerUid !== uid &&
              invited.owners.has(order.ownerUid) &&
              canReadOrder(order, uid),
          )
        : [],
    [data, invited.owners, uid],
  );
  return { orders, loading: loading || invited.loading, error: error ?? invited.error };
}
