import { useMemo } from 'react';
import { orderNets, totalNets } from '../lib/settle/index.ts';
import { personShares, validateOrder } from '../lib/splits/index.ts';
import type { Order } from '../types.ts';
import { useOrders } from './useOrders.ts';

function calculate(order: Order) {
  try {
    if (typeof order.date !== 'string') return null;
    validateOrder(order);
    return { shares: personShares(order), nets: orderNets(order) };
  } catch {
    return null;
  }
}

export function useOrderBalances() {
  const { orders, loading, error } = useOrders();
  const balances = useMemo(() => {
    const rows = orders.map((order) => ({ order, calculated: calculate(order) }));
    const validOrders = rows.flatMap(({ order, calculated }) => (calculated ? [order] : []));
    return {
      rows,
      validOrders,
      totals: totalNets(validOrders),
      hasInvalidOrders: validOrders.length !== orders.length,
    };
  }, [orders]);
  return { ...balances, loading, error };
}
