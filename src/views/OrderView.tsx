import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, Card, LargeTitle, ListGroup, ListRow } from '../components/index.ts';
import { FROM_ORDERS } from '../components/navOrigin.ts';
import { useRepo } from '../data/RepoProvider.tsx';
import { useBags, useUid } from '../hooks/useBags.ts';
import { useOrder } from '../hooks/useOrders.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { useToday } from '../hooks/useToday.ts';
import { formatCents, formatGrams } from '../lib/format/index.ts';
import { currentG } from '../lib/inventory/index.ts';
import { isReceived, orderSeller } from '../lib/orders/status.ts';
import { orderNets } from '../lib/settle/index.ts';
import {
  itemCost,
  orderPeople,
  personShares,
  sharedOrderPeople,
  validateOrder,
} from '../lib/splits/index.ts';
import { unreceiveOrderOps } from '../lib/writes/receive.ts';
import type { Order } from '../types.ts';
import { BalanceTable } from './BalanceTable.tsx';
import { OrderPayments } from './OrderPayments.tsx';
import { OrderSharesTable } from './OrderSharesTable.tsx';
import { OrderStatusLabel } from './OrderStatus.tsx';
import { ErrorText } from './sheets/fields.tsx';
import { ReceiveOrderSheet } from './sheets/ReceiveOrderSheet.tsx';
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

/** Keyed by order ID, so receiving state and errors never carry over to another order. */
export default function OrderView() {
  const { id } = useParams();
  return <OrderDetail key={id} id={id} />;
}

function OrderDetail({ id }: { id: string | undefined }) {
  const uid = useUid();
  const { data: order, sharedOwnerName, loading, error } = useOrder(id);
  const { settings } = usePeople();
  const { bags, loading: bagsLoading, error: bagsError } = useBags();
  // Receiving and undoing build ops from the order's bags, so wait until they have all loaded.
  const bagsReady = !bagsLoading && !bagsError;
  const repo = useRepo();
  const today = useToday();
  const [receiving, setReceiving] = useState(false);
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const busy = useRef(false);
  const editable = order?.ownerUid === uid;
  const people = !order
    ? []
    : editable
      ? orderPeople(order, settings.people)
      : sharedOrderPeople(order, sharedOwnerName);
  const names = new Map(people.map(({ id, name }) => [id, name]));
  const linkedBags = editable ? bags.filter((bag) => bag.orderRef?.orderId === id) : [];
  const calculated = order && calculateOrder(order);

  async function unreceive(target: Order) {
    if (busy.current) return;
    setReceiveError(null);
    let ops;
    try {
      ops = unreceiveOrderOps(uid, target, bags, { access: settings });
    } catch (cause) {
      setReceiveError(cause instanceof Error ? cause.message : 'Could not undo receiving');
      return;
    }
    busy.current = true;
    setUndoing(true);
    try {
      await repo.commit(ops);
    } catch (cause) {
      setReceiveError(cause instanceof Error ? cause.message : 'Could not undo receiving');
    } finally {
      busy.current = false;
      setUndoing(false);
    }
  }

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
          <p className="hint order-meta">
            <OrderStatusLabel order={order} today={today} />
            <span>Seller {orderSeller(order)}</span>
            <time dateTime={order.date}>{order.date}</time>
          </p>
          {editable && (
            <div className="order-actions">
              {isReceived(order) ? (
                // Orders saved before receiving existed have no date to undo, and moving their
                // bags back to the order's month could silently change which month they spend in.
                order.receivedOn && (
                  <Button
                    variant="secondary"
                    disabled={undoing || !bagsReady}
                    onClick={() => void unreceive(order)}
                  >
                    Mark as not received
                  </Button>
                )
              ) : (
                <Button
                  disabled={!bagsReady}
                  onClick={() => {
                    setReceiveError(null);
                    setReceiving(true);
                  }}
                >
                  Mark received
                </Button>
              )}
              <ErrorText message={receiveError ?? bagsError?.message ?? null} />
            </div>
          )}
          {editable && receiving && (
            <ReceiveOrderSheet
              order={order}
              bags={bags}
              access={settings}
              onClose={() => setReceiving(false)}
            />
          )}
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
                      detail={bag.inTransit ? 'On the way' : undefined}
                      trailing={formatGrams(currentG(bag))}
                      to={'/bag/' + bag.id}
                      linkState={FROM_ORDERS}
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
