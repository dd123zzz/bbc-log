import { pairBalances } from '../lib/settle/index.ts';
import { balanceAmountsFor, sumBalanceAmounts } from '../lib/settle/balanceSummary.ts';
import { useOrderBalances } from './useOrderBalances.ts';
import { usePeople } from './usePeople.ts';
import { useSharedBalances } from './useSharedBalances.ts';

export function useAccountBalances() {
  const personal = useOrderBalances();
  const people = usePeople();
  const shared = useSharedBalances();
  const { selfId } = people.settings;
  const peopleOrder = people.settings.people.map(({ id }) => id).filter((id) => id !== selfId);
  if (selfId) peopleOrder.unshift(selfId);

  const pairs = pairBalances(personal.validOrders, peopleOrder);
  const amounts = sumBalanceAmounts([
    balanceAmountsFor(selfId, personal.totals, pairs),
    shared.amounts,
  ]);
  const incomplete =
    personal.hasInvalidOrders ||
    shared.incomplete ||
    (personal.validOrders.length > 0 && !selfId) ||
    Boolean(personal.error || people.error || shared.error);

  return {
    personal,
    people,
    shared,
    peopleOrder,
    pairs,
    amounts,
    incomplete,
    loading: personal.loading || people.loading || shared.loading,
  };
}
