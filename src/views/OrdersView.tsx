import { useNavigate } from 'react-router-dom';
import { Card, LargeTitle, ListGroup, ListRow } from '../components/index.ts';
import { PlusIcon } from '../components/icons.tsx';
import { useOrders } from '../hooks/useOrders.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { formatCents } from '../lib/format/index.ts';
import { personShares } from '../lib/splits/index.ts';
import './views.css';

export default function OrdersView() {
  const navigate = useNavigate();
  const { orders, loading, error } = useOrders();
  const {
    settings: { selfId },
  } = usePeople();
  const sorted = [...orders].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <>
      <LargeTitle
        title="Orders"
        action={{ label: 'New order', icon: <PlusIcon />, onClick: () => navigate('/orders/new') }}
      />
      {error && (
        <p role="alert" className="banner">
          {error.message}
        </p>
      )}
      {loading && <p className="empty">Loading…</p>}
      {!loading && !error && orders.length === 0 && <p className="empty">No orders yet.</p>}
      {sorted.length > 0 && (
        <Card>
          <ListGroup aria-label="Orders">
            {sorted.map((order) => {
              const share = selfId ? personShares(order)[selfId]?.totalCents : undefined;
              const itemCount = order.items.length;
              return (
                <ListRow
                  key={order.id}
                  title={order.title}
                  detail={order.date + ' · ' + itemCount + (itemCount === 1 ? ' item' : ' items')}
                  trailing={share === undefined ? undefined : 'My share ' + formatCents(share)}
                  to={'/orders/' + order.id}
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
