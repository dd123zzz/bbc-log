import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, LargeTitle, ListGroup, ListRow, Sheet } from '../components/index.ts';
import { useOrderBalances } from '../hooks/useOrderBalances.ts';
import { usePaymentCommit } from '../hooks/usePaymentCommit.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { useSharedBalances } from '../hooks/useSharedBalances.ts';
import { formatCents } from '../lib/format/index.ts';
import {
  pairBalances,
  pairOverpayMessage,
  settlePairOps,
  type PairBalance,
} from '../lib/settle/index.ts';
import { balanceAmountsFor, sumBalanceAmounts } from '../lib/settle/balanceSummary.ts';
import { BalanceSummary, BalanceTable } from './BalanceTable.tsx';
import { PartnerBalances } from './PartnerBalances.tsx';
import { ErrorText } from './sheets/fields.tsx';
import { paymentCents } from './sheets/helpers.ts';
import { AmountField } from './sheets/paymentFields.tsx';
import './views.css';

function orderCount(count: number): string {
  return count + (count === 1 ? ' order' : ' orders');
}

function sameDebts(a: PairBalance, b: PairBalance): boolean {
  return (
    a.from === b.from &&
    a.to === b.to &&
    a.orders.length === b.orders.length &&
    a.orders.every((debt, index) => {
      const other = b.orders[index];
      return (
        debt.orderId === other.orderId &&
        debt.from === other.from &&
        debt.to === other.to &&
        debt.amountCents === other.amountCents
      );
    })
  );
}

export default function BalancesView() {
  const { validOrders, totals, hasInvalidOrders, error, loading } = useOrderBalances();
  const { settings, loading: peopleLoading, error: peopleError } = usePeople();
  const { commit, pending, error: commitError, clearError } = usePaymentCommit();
  const [selection, setSelection] = useState<PairBalance | null>(null);
  const [amount, setAmount] = useState('');
  const { selfId, people } = settings;
  const peopleOrder = people.map(({ id }) => id).filter((id) => id !== selfId);
  const names = new Map(people.map(({ id, name }) => [id, name]));
  for (const order of validOrders.toSorted((a, b) => a.date.localeCompare(b.date))) {
    for (const id of order.participants) {
      if (order.people && Object.hasOwn(order.people, id)) names.set(id, order.people[id].name);
    }
  }
  if (selfId) {
    peopleOrder.unshift(selfId);
    names.set(selfId, 'Me');
  }
  const name = (id: string) => names.get(id) ?? 'Unknown';
  const pairs = pairBalances(validOrders, peopleOrder);
  const shared = useSharedBalances();
  const failure = error ?? peopleError;
  const ready = !loading && !peopleLoading && !failure;
  const balancesLoading = loading || peopleLoading || shared.loading;
  const incomplete =
    hasInvalidOrders ||
    shared.incomplete ||
    (validOrders.length > 0 && !selfId) ||
    Boolean(failure || shared.error);
  const amounts = sumBalanceAmounts([balanceAmountsFor(selfId, totals, pairs), shared.amounts]);
  const even = selection?.amountCents === 0;
  const bothWays = selection?.orders.some(({ from }) => from !== selection.from) ?? false;

  function open(pair: PairBalance) {
    clearError();
    setAmount((pair.amountCents / 100).toFixed(2));
    setSelection(pair);
  }

  function close() {
    if (!pending) setSelection(null);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection) return;
    const { from: a, to: b } = selection;
    void commit(
      ({ today: at, newId }) => {
        if (!pairs.some((pair) => sameDebts(selection, pair))) {
          throw new RangeError(
            'These order debts changed. Close this sheet and choose the current balance.',
          );
        }
        const amountCents = bothWays ? undefined : paymentCents(amount);
        if (amountCents !== undefined && amountCents > selection.amountCents) {
          throw new RangeError(pairOverpayMessage(name(a), name(b), selection.amountCents));
        }
        return settlePairOps(validOrders, {
          a,
          b,
          at,
          newId,
          nameOf: name,
          ...(amountCents === undefined ? {} : { amountCents }),
        });
      },
      () => setSelection(null),
    );
  }

  return (
    <>
      <Link to="/orders" className="back-link">
        ‹ Orders
      </Link>
      <LargeTitle title="Balances" />
      {!balancesLoading && (
        <Card className="balances-card balances-card--summary">
          <BalanceSummary {...amounts} incomplete={incomplete} />
          {incomplete && <p className="hint">Some balances couldn&apos;t be included.</p>}
        </Card>
      )}
      {failure && (
        <p role="alert" className="banner">
          {failure.message}
        </p>
      )}
      {(loading || peopleLoading) && <p className="empty">Loading…</p>}
      {ready && (
        <>
          <h2 className="section-title">Your own orders</h2>
          <h3 className="section-title">Per-person balances</h3>
          <BalanceTable label="Per-person balances" ids={peopleOrder} names={names} nets={totals} />
          <h3 className="section-title" id="settle-up-heading">
            Settle up
          </h3>
          {pairs.length ? (
            <Card>
              <ListGroup aria-labelledby="settle-up-heading">
                {pairs.map((pair) => {
                  const { from, to, amountCents, orders } = pair;
                  const count = orderCount(orders.length);
                  const title =
                    amountCents === 0
                      ? name(from) + ' and ' + name(to) + ' are even · ' + count + ' to close'
                      : name(from) +
                        ' pays ' +
                        name(to) +
                        ' ' +
                        formatCents(amountCents) +
                        ' · ' +
                        count;
                  return (
                    <ListRow
                      key={JSON.stringify([from, to])}
                      title={title}
                      actions={
                        <Button
                          variant="secondary"
                          disabled={pending}
                          aria-label={
                            amountCents === 0
                              ? `Close out ${name(from)} and ${name(to)}`
                              : `Record ${name(from)} pays ${name(to)} ${formatCents(amountCents)}`
                          }
                          onClick={() => open(pair)}
                        >
                          {amountCents === 0 ? 'Close out' : 'Record'}
                        </Button>
                      }
                    />
                  );
                })}
              </ListGroup>
            </Card>
          ) : (
            <p className="empty">No order debts to settle.</p>
          )}
        </>
      )}
      <PartnerBalances groups={shared.groups} loading={shared.loading} error={shared.error} />
      <Sheet
        open={selection !== null}
        title={even ? 'Close out' : 'Record payment'}
        onClose={close}
      >
        {selection && (
          <form className="payment-form" noValidate onSubmit={save}>
            {even ? (
              <p>
                Record offsetting payments on {orderCount(selection.orders.length)}? No money
                changes hands.
              </p>
            ) : (
              <>
                <p>
                  {name(selection.from)} pays {name(selection.to)}
                </p>
                <AmountField
                  value={amount}
                  readOnly={bothWays}
                  disabled={pending}
                  description={
                    'Up to ' +
                    formatCents(selection.amountCents) +
                    ' across ' +
                    orderCount(selection.orders.length)
                  }
                  onChange={(value) => {
                    setAmount(value);
                    clearError();
                  }}
                />
                {bothWays && <p className="hint">Settles in full (debts go both ways)</p>}
              </>
            )}
            <ErrorText message={commitError} />
            <div className="actions">
              <Button variant="secondary" onClick={close} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {even ? 'Close out' : 'Save'}
              </Button>
            </div>
          </form>
        )}
      </Sheet>
    </>
  );
}
