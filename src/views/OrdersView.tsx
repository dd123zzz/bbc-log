import { Link, useNavigate } from 'react-router-dom';
import { Card, LargeTitle, ListGroup, ListRow } from '../components/index.ts';
import { PlusIcon } from '../components/icons.tsx';
import { useOrderBalances } from '../hooks/useOrderBalances.ts';
import { useSharedBalances } from '../hooks/useSharedBalances.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { formatCents } from '../lib/format/index.ts';
import { balanceAmountsFor, sumBalanceAmounts } from '../lib/settle/balanceSummary.ts';
import { pairBalances } from '../lib/settle/index.ts';
import { BalanceSummary, MyNet } from './BalanceTable.tsx';
import './order-plan.css';
import './views.css';

export default function OrdersView() {
  const navigate = useNavigate();
  const { rows, validOrders, totals, loading, error, hasInvalidOrders } = useOrderBalances();
  const shared = useSharedBalances();
  const {
    settings: { selfId },
    loading: peopleLoading,
    error: peopleError,
  } = usePeople();
  const sorted = rows.toSorted((a, b) =>
    String(b.order.date ?? '').localeCompare(String(a.order.date ?? '')),
  );
  const amounts = sumBalanceAmounts([
    balanceAmountsFor(selfId, totals, pairBalances(validOrders, [])),
    shared.amounts,
  ]);
  const incomplete =
    hasInvalidOrders ||
    shared.incomplete ||
    (validOrders.length > 0 && !selfId) ||
    Boolean(error || peopleError || shared.error);
  const balancesLoading = loading || peopleLoading || shared.loading;
  return (
    <>
      <LargeTitle
        title="Orders"
        action={{ label: 'New order', icon: <PlusIcon />, onClick: () => navigate('/orders/new') }}
      />
      <div className="orders-overview">
        {!balancesLoading && (
          <Card className="balances-card">
            <Link to="/balances" className="balances-card__link">
              <span>Balances</span> <BalanceSummary {...amounts} incomplete={incomplete} />
              <span aria-hidden="true">›</span>
            </Link>
            {incomplete && <p className="hint">Some balances couldn&apos;t be included.</p>}
          </Card>
        )}
        <Link className="btn btn--secondary" to="/orders/plan">
          Plan an order
        </Link>
      </div>
      {error && (
        <p role="alert" className="banner">
          {error.message}
        </p>
      )}
      {loading && <p className="empty">Loading…</p>}
      {!loading && !error && rows.length === 0 && (
        <p className="empty">
          {shared.orders.length ? 'No orders of your own yet.' : 'No orders yet.'}
        </p>
      )}
      {sorted.length > 0 && (
        <Card>
          <ListGroup aria-label="Orders">
            {sorted.map(({ order, calculated }) => {
              const to = '/orders/' + order.id;
              if (!calculated) {
                return (
                  <ListRow
                    key={order.id}
                    title={order.title}
                    detail="Couldn't calculate this order"
                    to={to}
                  />
                );
              }
              const share = selfId ? calculated.shares[selfId]?.totalCents : undefined;
              const net =
                selfId && Object.hasOwn(calculated.nets, selfId) ? calculated.nets[selfId] : 0;
              const itemCount = order.items.length;
              return (
                <ListRow
                  key={order.id}
                  title={order.title}
                  to={to}
                  detail={order.date + ' · ' + itemCount + (itemCount === 1 ? ' item' : ' items')}
                  trailing={
                    <span className="order-row-balances">
                      {share !== undefined && <span>My share {formatCents(share)}</span>}
                      {selfId && <MyNet net={net} settled="Settled" />}
                    </span>
                  }
                />
              );
            })}
          </ListGroup>
        </Card>
      )}
      <h2 className="section-title" id="shared-orders">
        Shared with me
      </h2>
      {shared.error && (
        <p role="alert" className="banner">
          {shared.error.message}
        </p>
      )}
      {shared.loading && <p className="empty">Loading shared orders…</p>}
      {!shared.loading && !shared.error && shared.orders.length === 0 && (
        <p className="empty">No shared orders.</p>
      )}
      {shared.orders.length > 0 && (
        <Card>
          <ListGroup aria-labelledby="shared-orders">
            {shared.orders
              .toSorted((a, b) => String(b.date).localeCompare(String(a.date)))
              .map((order) => (
                <ListRow
                  key={order.id}
                  title={order.title}
                  detail={order.date}
                  to={'/orders/' + order.id}
                />
              ))}
          </ListGroup>
        </Card>
      )}
      <div className="fab-clearance" aria-hidden="true" />
    </>
  );
}
