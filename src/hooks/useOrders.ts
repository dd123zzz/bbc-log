import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useCollection, useDoc, useRepo } from '../data/RepoProvider.tsx';
import { hasApprovedGrant } from '../lib/access/grants.ts';
import { canReadOrder } from '../lib/access/index.ts';
import type { Repo } from '../data/repo.ts';
import type { Order } from '../types.ts';
import { useUid } from './useBags.ts';
import { useClaimedInvites } from './useInvites.ts';

export function useOrders() {
  const uid = useUid();
  const { data, loading, error } = useCollection<Order>('orders', [['ownerUid', '==', uid]]);
  const orders = useMemo(() => Object.values(data), [data]);
  return { orders, loading, error };
}

function useApprovedGrants() {
  const { data, loading, error } = useClaimedInvites();
  const grants = useMemo(
    () =>
      Object.values(data)
        .filter(hasApprovedGrant)
        .map(({ ownerUid, approvedRevision }) => [ownerUid, String(approvedRevision)] as const),
    [data],
  );
  return { grants, loading, error };
}

export function useOrder(id?: string) {
  const { user } = useAuth();
  const result = useDoc<Order>(id ? 'orders/' + id : null);
  const invited = useApprovedGrants();
  const order = result.data;
  const shared = !!order && order.ownerUid !== user?.uid;

  const data =
    order &&
    user &&
    canReadOrder(order, user.uid) &&
    (!shared ||
      invited.grants.some(
        ([owner, grant]) => owner === order.ownerUid && order.viewerGrants?.includes(grant),
      ))
      ? order
      : null;
  return {
    data,
    loading: result.loading || (shared && invited.loading),
    error: result.error ?? (shared ? invited.error : null),
  };
}

interface OrderList {
  orders: Order[];
  error: Error | null;
}

export function useSharedOrders() {
  const uid = useAuth().user?.uid;
  const repo = useRepo();
  const invited = useApprovedGrants();
  const key = JSON.stringify(invited.grants);
  const [state, setState] = useState<{
    key: string;
    repo: Repo;
    uid: string;
    lists: Map<string, OrderList>;
  } | null>(null);

  useEffect(() => {
    if (!uid) return;
    const grants = JSON.parse(key) as [string, string][];
    let active = true;
    const lists = new Map<string, OrderList>();
    const subscriptions = grants.map(([owner, grant]) => {
      const update = (value: OrderList) => {
        if (!active) return;
        lists.set(owner, value);
        setState({ key, repo, uid, lists: new Map(lists) });
      };
      return repo.subscribeCollection<Order>(
        'orders',
        (data) =>
          update({
            orders: Object.values(data).filter((order) => canReadOrder(order, uid)),
            error: null,
          }),
        {
          where: [
            ['ownerUid', '==', owner],
            ['viewerGrants', 'array-contains', grant],
          ],
        },
        (error) => update({ orders: [], error }),
      );
    });
    return () => {
      active = false;
      subscriptions.forEach((off) => off());
    };
  }, [key, repo, uid]);

  const lists =
    state?.key === key && state.uid === uid && state.repo === repo
      ? Array.from(state.lists.values())
      : [];
  return {
    orders: lists.flatMap(({ orders }) => orders),
    loading: invited.loading || lists.length < invited.grants.length,
    error: invited.error ?? lists.find(({ error }) => error)?.error ?? null,
  };
}
