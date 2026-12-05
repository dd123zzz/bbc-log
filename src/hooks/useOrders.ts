import { useMemo } from 'react';
import { useCollection, useDoc } from '../data/RepoProvider.tsx';
import type { Order } from '../types.ts';
import { useUid } from './useBags.ts';

export function useOrders() {
  const uid = useUid();
  const { data, loading, error } = useCollection<Order>('orders', [['ownerUid', '==', uid]]);
  const orders = useMemo(() => Object.values(data), [data]);
  return { orders, loading, error };
}

export function useOrder(id?: string) {
  return useDoc<Order>(id ? 'orders/' + id : null);
}
