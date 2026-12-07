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

function useApprovedInvites() {
  const { data, loading, error } = useClaimedInvites();
  const invites = useMemo(() => Object.values(data).filter(hasApprovedGrant), [data]);
  return { invites, loading, error };
}

export function useOrder(id?: string) {
  const { user } = useAuth();
  const result = useDoc<Order>(id ? 'orders/' + id : null);
  const approved = useApprovedInvites();
  const order = result.data;
  const shared = !!order && order.ownerUid !== user?.uid;
  const invite = shared
    ? approved.invites.find(
        ({ ownerUid, approvedRevision }) =>
          ownerUid === order.ownerUid && order.viewerGrants?.includes(String(approvedRevision)),
      )
    : undefined;

  const data = order && user && canReadOrder(order, user.uid) && (!shared || invite) ? order : null;
  return {
    data,
    sharedOwnerName: invite?.ownerName,
    loading: result.loading || (shared && approved.loading),
    error: result.error ?? (shared ? approved.error : null),
  };
}

interface OrderList {
  orders: Order[];
  error: Error | null;
}

export function useSharedOrders() {
  const uid = useAuth().user?.uid;
  const repo = useRepo();
  const approved = useApprovedInvites();
  const key = JSON.stringify(
    approved.invites.map(({ ownerUid, approvedRevision }) => [ownerUid, String(approvedRevision)]),
  );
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
    ownerNames: new Map(approved.invites.map(({ ownerUid, ownerName }) => [ownerUid, ownerName])),
    loading: approved.loading || lists.length < approved.invites.length,
    error: approved.error ?? lists.find(({ error }) => error)?.error ?? null,
  };
}
