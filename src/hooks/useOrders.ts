import { useMemo } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useCollection, useDoc } from '../data/RepoProvider.tsx';
import { canReadOrder } from '../lib/access/index.ts';
import type { Order } from '../types.ts';
import { useUid } from './useBags.ts';

export function useOrders() {
  const uid = useUid();
  const { data, loading, error } = useCollection<Order>('orders', [['ownerUid', '==', uid]]);
  const orders = useMemo(() => Object.values(data), [data]);
  return { orders, loading, error };
}

export function useOrder(id?: string) {
  const { user } = useAuth();
  const result = useDoc<Order>(id ? 'orders/' + id : null);
  const data = result.data && user && canReadOrder(result.data, user.uid) ? result.data : null;
  return { ...result, data };
}

export function useSharedOrders() {
  const { user } = useAuth();
  const { data, loading, error } = useCollection<Order>(
    user ? 'orders' : null,
    user ? [['viewerUids', 'array-contains', user.uid]] : undefined,
  );
  const orders = useMemo(
    () =>
      user
        ? Object.values(data).filter(
            (order) => order.ownerUid !== user.uid && canReadOrder(order, user.uid),
          )
        : [],
    [data, user],
  );
  return { orders, loading, error };
}
