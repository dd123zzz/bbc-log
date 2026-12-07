import { viewerPersonId } from '../access/index.ts';
import { sharedOrderPeople, validateOrder } from '../splits/index.ts';
import type { Order } from '../../types.ts';
import { pairBalances, totalNets, type PairBalance } from './index.ts';

export interface BalanceAmounts {
  owesCents: number;
  owedCents: number;
}

export function sumBalanceAmounts(amounts: readonly BalanceAmounts[]): BalanceAmounts {
  return amounts.reduce(
    (total, amount) => ({
      owesCents: total.owesCents + amount.owesCents,
      owedCents: total.owedCents + amount.owedCents,
    }),
    { owesCents: 0, owedCents: 0 },
  );
}

export function balanceAmountsFor(
  personId: string | undefined,
  nets: Record<string, number>,
  pairs: readonly PairBalance[],
): BalanceAmounts {
  let owedCents = 0;
  let owesCents = 0;
  if (!personId) return { owedCents, owesCents };
  for (const pair of pairs) {
    if (pair.from === personId) owesCents += pair.amountCents;
    if (pair.to === personId) owedCents += pair.amountCents;
  }
  const net = Object.hasOwn(nets, personId) ? nets[personId] : 0;
  // The net can include amounts outside participant-to-participant debts, such as an unpaid seller.
  const remainder = net - (owedCents - owesCents);
  return {
    owesCents: owesCents + Math.max(0, -remainder),
    owedCents: owedCents + Math.max(0, remainder),
  };
}

interface OwnerOrders {
  name: string;
  names: Map<string, string>;
  ordersByViewer: Map<string, Order[]>;
}

export function sharedOrderBalances(
  orders: Order[],
  viewerUid: string,
  ownerNames: ReadonlyMap<string, string>,
) {
  const byOwner = new Map<string, OwnerOrders>();
  const datedOrders = orders.filter((order) => typeof order.date === 'string');
  let incomplete = datedOrders.length !== orders.length;
  for (const order of datedOrders.toSorted((a, b) => a.date.localeCompare(b.date))) {
    const viewerId = viewerPersonId(order, viewerUid);
    if (!viewerId) {
      incomplete = true;
      continue;
    }
    try {
      validateOrder(order);
    } catch {
      incomplete = true;
      continue;
    }

    const people = sharedOrderPeople(order, ownerNames.get(order.ownerUid));
    const owner = byOwner.get(order.ownerUid) ?? {
      name: 'Order owner',
      names: new Map<string, string>(),
      ordersByViewer: new Map<string, Order[]>(),
    };
    for (const { id, name } of people) owner.names.set(id, name);
    owner.name = people[0]?.name ?? 'Order owner';
    const viewerOrders = owner.ordersByViewer.get(viewerId) ?? [];
    viewerOrders.push(order);
    owner.ordersByViewer.set(viewerId, viewerOrders);
    byOwner.set(order.ownerUid, owner);
  }
  const groups = [...byOwner].map(([uid, { name, names, ordersByViewer }]) => {
    const balances = [...ordersByViewer].map(([viewerId, viewerOrders]) => {
      const pairs = pairBalances(viewerOrders, [...names.keys()]);
      return {
        amounts: balanceAmountsFor(viewerId, totalNets(viewerOrders), pairs),
        rows: pairs.flatMap(({ from, to, amountCents }) => {
          if (from !== viewerId && to !== viewerId) return [];
          return [
            {
              key: JSON.stringify([viewerId, from === viewerId ? to : from]),
              other: names.get(from === viewerId ? to : from) ?? 'Unknown',
              amountCents: from === viewerId ? -amountCents : amountCents,
            },
          ];
        }),
      };
    });
    return {
      uid,
      name,
      amounts: sumBalanceAmounts(balances.map(({ amounts }) => amounts)),
      rows: balances.flatMap(({ rows }) => rows),
    };
  });
  return {
    groups,
    amounts: sumBalanceAmounts(groups.map(({ amounts }) => amounts)),
    incomplete,
  };
}

export type SharedBalanceGroup = ReturnType<typeof sharedOrderBalances>['groups'][number];
