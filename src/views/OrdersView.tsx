import { Link, useNavigate } from 'react-router-dom';
import { Card, LargeTitle, ListGroup, ListRow } from '../components/index.ts';
import { PlusIcon } from '../components/icons.tsx';
import { useAccountBalances } from '../hooks/useAccountBalances.ts';
import { formatCents } from '../lib/format/index.ts';
import { orderSeller } from '../lib/orders/status.ts';
import { BalanceSummary, MyNet } from './BalanceTable.tsx';
import { OrderStatusLabel } from './OrderStatus.tsx';
import './order-plan.css';
import './views.css';

export default function OrdersView() {
  const navigate = useNavigate();
  const {
    personal: { rows, loading, error },
    people: {
      settings: { selfId },
    },
    shared,
    amounts,
    incomplete,
    loading: balancesLoading,
  } = useAccountBalances();
  const sorted = rows.toSorted((a, b) =>
    String(b.order.date ?? '').localeCompare(String(a.order.date ?? '')),
  );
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
                    trailing={<OrderStatusLabel order={order} />}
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
                  detail={
                    <>
                      {orderSeller(order)} · <span className="nowrap">{order.date}</span> ·{' '}
                      <span className="nowrap">
                        {itemCount + (itemCount === 1 ? ' item' : ' items')}
                      </span>
                    </>
                  }
                  trailing={
                    <span className="order-row-balances">
                      <OrderStatusLabel order={order} />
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
                  detail={
                    <>
                      {orderSeller(order)} · <span className="nowrap">{order.date}</span>
                    </>
                  }
                  trailing={<OrderStatusLabel order={order} />}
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
