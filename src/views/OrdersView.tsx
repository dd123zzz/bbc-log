import { Link, useNavigate } from 'react-router-dom';
import { Card, LargeTitle, ListGroup, ListRow } from '../components/index.ts';
import { PlusIcon } from '../components/icons.tsx';
import { useOrderBalances } from '../hooks/useOrderBalances.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { formatCents } from '../lib/format/index.ts';
import { MyNet } from './BalanceTable.tsx';
import './order-plan.css';
import './views.css';

export default function OrdersView() {
  const navigate = useNavigate();
  const { rows, totals, loading, error, hasInvalidOrders } = useOrderBalances();
  const {
    settings: { selfId },
    loading: peopleLoading,
  } = usePeople();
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
        {!loading && !peopleLoading && !error && (
          <Card className="balances-card">
            <Link to="/balances" className="balances-card__link">
              <span>Balances</span>{' '}
              <MyNet net={selfId && Object.hasOwn(totals, selfId) ? totals[selfId] : 0} />
              <span aria-hidden="true">›</span>
            </Link>
            {hasInvalidOrders && <p className="hint">Some orders couldn't be included.</p>}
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
      {!loading && !error && rows.length === 0 && <p className="empty">No orders yet.</p>}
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
      <div className="fab-clearance" aria-hidden="true" />
    </>
  );
}
