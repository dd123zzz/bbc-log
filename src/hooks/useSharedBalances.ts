import { useAuth } from '../auth/AuthProvider.tsx';
import { sharedOrderBalances } from '../lib/settle/balanceSummary.ts';
import { useSharedOrders } from './useOrders.ts';

export function useSharedBalances() {
  const uid = useAuth().user?.uid ?? '';
  const shared = useSharedOrders();
  return { ...shared, ...sharedOrderBalances(shared.orders, uid, shared.ownerNames) };
}
