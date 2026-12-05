import { useNavigate } from 'react-router-dom';
import { Card, LargeTitle, ListGroup, ListRow } from '../components/index.ts';
import { PlusIcon } from '../components/icons.tsx';
import { useOrders } from '../hooks/useOrders.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { formatCents } from '../lib/format/index.ts';
import { orderNets } from '../lib/settle/index.ts';
import { personShares, validateOrder } from '../lib/splits/index.ts';
import type { Order } from '../types.ts';
import './views.css';

function calculateRow(order: Order, selfId?: string) {
  try {
    validateOrder(order);
    const shares = personShares(order);
    const nets = orderNets(order);
    return { share: selfId ? shares[selfId]?.totalCents : undefined, nets };
  } catch {
    return null;
  }
}

function OrderRow({ order, selfId }: { order: Order; selfId?: string }) {
  const to = '/orders/' + order.id;
  const calculated = calculateRow(order, selfId);
  if (!calculated) {
    return <ListRow title={order.title} detail="Couldn't calculate this order" to={to} />;
  }
  const { share } = calculated;
  const itemCount = order.items.length;
  return (
    <ListRow
      title={order.title}
      detail={order.date + ' · ' + itemCount + (itemCount === 1 ? ' item' : ' items')}
      trailing={share === undefined ? undefined : 'My share ' + formatCents(share)}
      to={to}
    />
  );
}

export default function OrdersView() {
  const navigate = useNavigate();
  const { orders, loading, error } = useOrders();
  const {
    settings: { selfId },
  } = usePeople();
  const sorted = [...orders].sort((a, b) =>
    String(b.date ?? '').localeCompare(String(a.date ?? '')),
  );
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
            {sorted.map((order) => (
              <OrderRow key={order.id} order={order} selfId={selfId} />
            ))}
          </ListGroup>
        </Card>
      )}
      <div className="fab-clearance" aria-hidden="true" />
    </>
  );
}
