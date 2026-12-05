import { useMemo } from 'react';
import { useCollection } from '../data/RepoProvider.tsx';
import type { Order } from '../types.ts';
import { useUid } from './useBags.ts';

export function useOrders() {
  const uid = useUid();
  const { data, loading, error } = useCollection<Order>('orders', [['ownerUid', '==', uid]]);
  const orders = useMemo(() => Object.values(data), [data]);
  return { orders, loading, error };
}
