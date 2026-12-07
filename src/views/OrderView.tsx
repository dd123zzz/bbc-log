import { Link, useParams } from 'react-router-dom';
import { Card, LargeTitle, ListGroup, ListRow } from '../components/index.ts';
import { useBags, useUid } from '../hooks/useBags.ts';
import { useOrder } from '../hooks/useOrders.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { formatCents, formatGrams } from '../lib/format/index.ts';
import { currentG } from '../lib/inventory/index.ts';
import { orderNets } from '../lib/settle/index.ts';
import {
  itemCost,
  orderPeople,
  personShares,
  sharedOrderPeople,
  validateOrder,
} from '../lib/splits/index.ts';
import type { Order } from '../types.ts';
import { BalanceTable } from './BalanceTable.tsx';
import { OrderPayments } from './OrderPayments.tsx';
import { OrderSharesTable } from './OrderSharesTable.tsx';
import { bagLabel } from './sheets/helpers.ts';
import './orders.css';
import './views.css';

function calculateOrder(order: Order) {
  try {
    validateOrder(order);
    return {
      shares: personShares(order),
      nets: orderNets(order),
      items: order.items.map((item) => ({ item, cost: itemCost(order, item) })),
    };
  } catch {
    return null;
  }
}

export default function OrderView() {
  const { id } = useParams();
  const uid = useUid();
  const { data: order, sharedOwnerName, loading, error } = useOrder(id);
  const { settings } = usePeople();
  const { bags } = useBags();
  const editable = order?.ownerUid === uid;
  const people = !order
    ? []
    : editable
      ? orderPeople(order, settings.people)
      : sharedOrderPeople(order, sharedOwnerName);
  const names = new Map(people.map(({ id, name }) => [id, name]));
  const linkedBags = editable ? bags.filter((bag) => bag.orderRef?.orderId === id) : [];
  const calculated = order && calculateOrder(order);

  return (
    <>
      <Link to="/orders" className="back-link">
        ‹ Orders
      </Link>
      <LargeTitle title={order?.title ?? 'Order'}>
        {order && editable && (
          <Link className="btn btn--secondary" to={'/orders/' + order.id + '/edit'}>
            Edit
          </Link>
        )}
      </LargeTitle>
      {error && (
        <p role="alert" className="banner">
          {error.message}
        </p>
      )}
      {loading && <p className="empty">Loading…</p>}
      {!loading && !error && !order && <p className="empty">Order not found.</p>}
      {order && !calculated && (
        <Card>
          <ListGroup aria-label="Order calculation">
            <ListRow title="Couldn't calculate this order" />
          </ListGroup>
        </Card>
      )}
      {order && calculated && (
        <>
          <p className="hint">
            <time dateTime={order.date}>{order.date}</time>
          </p>
          <h2 className="section-title">Item costs</h2>
          <Card>
            <div
              className="order-table-scroll"
              role="region"
              aria-label="Item breakdown"
              tabIndex={0}
            >
              <table className="order-table tabular" aria-label="Item costs">
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Coffee</th>
                    <th scope="col">Tariff</th>
                    <th scope="col">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {calculated.items.map(({ item, cost }) => (
                    <tr key={item.id}>
                      <th scope="row">
                        {item.name}
                        <span className="order-table__detail">{item.roaster}</span>
                      </th>
                      <td>{formatCents(cost.coffeeCents)}</td>
                      <td>{formatCents(cost.tariffCents)}</td>
                      <td>{formatCents(cost.totalCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <h2 className="section-title">Shares</h2>
          <OrderSharesTable
            shares={calculated.shares}
            participants={order.participants}
            people={people}
          />
          {linkedBags.length > 0 && (
            <>
              <h2 className="section-title">My bags</h2>
              <Card>
                <ListGroup aria-label="My bags">
                  {linkedBags.map((bag) => (
                    <ListRow
                      key={bag.id}
                      title={bagLabel(bag)}
                      trailing={formatGrams(currentG(bag))}
                      to={'/bag/' + bag.id}
                    />
                  ))}
                </ListGroup>
              </Card>
            </>
          )}
          <OrderPayments key={order.id} order={order} names={names} editable={editable} />
          <h2 className="section-title">Order balances</h2>
          <BalanceTable
            label="Order balances"
            ids={order.participants}
            names={names}
            nets={calculated.nets}
          />
        </>
      )}
    </>
  );
}
