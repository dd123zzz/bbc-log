import { useAuth } from '../auth/AuthProvider.tsx';
import { Card, ListGroup, ListRow } from '../components/index.ts';
import { useSharedOrders } from '../hooks/useOrders.ts';
import { viewerPersonId } from '../lib/access/index.ts';
import { formatCents } from '../lib/format/index.ts';
import { pairBalances } from '../lib/settle/index.ts';
import { orderPeople, validateOrder } from '../lib/splits/index.ts';
import type { Order } from '../types.ts';

interface OwnerOrders {
  name: string;
  names: Map<string, string>;
  ordersByViewer: Map<string, Order[]>;
}

function sharedBalances(orders: Order[], email: string) {
  const byOwner = new Map<string, OwnerOrders>();
  let incomplete = false;
  const datedOrders = orders.filter((order) => typeof order.date === 'string');
  for (const order of datedOrders.toSorted((a, b) => a.date.localeCompare(b.date))) {
    const viewerId = viewerPersonId(order, email);
    if (!viewerId) {
      incomplete = true;
      continue;
    }
    try {
      validateOrder(order);
    } catch {
      incomplete = true;
      continue;
    }

    // The editor and planner put the owner's own participant first.
    const people = orderPeople(order, []);
    const owner = byOwner.get(order.ownerUid) ?? {
      name: 'Unknown',
      names: new Map<string, string>(),
      ordersByViewer: new Map<string, Order[]>(),
    };
    for (const { id, name } of people) owner.names.set(id, name);
    owner.name = people[0]?.name ?? 'Unknown';
    const viewerOrders = owner.ordersByViewer.get(viewerId) ?? [];
    viewerOrders.push(order);
    owner.ordersByViewer.set(viewerId, viewerOrders);
    byOwner.set(order.ownerUid, owner);
  }
  return { byOwner, incomplete: incomplete || datedOrders.length !== orders.length };
}

export function PartnerBalances() {
  const { user } = useAuth();
  const { orders, loading, error } = useSharedOrders();
  if (error)
    return (
      <p role="alert" className="banner">
        {error.message}
      </p>
    );
  if (loading) return <p className="empty">Loading shared balances…</p>;
  if (!orders.length || !user?.email) return null;

  const { byOwner, incomplete } = sharedBalances(orders, user.email);
  return (
    <>
      {[...byOwner].map(([uid, { name, names, ordersByViewer }]) => {
        const label = 'With ' + name;
        const rows = [...ordersByViewer].flatMap(([viewerId, viewerOrders]) =>
          pairBalances(viewerOrders, [...names.keys()]).flatMap(({ from, to, amountCents }) => {
            if (from !== viewerId && to !== viewerId) return [];
            const otherId = from === viewerId ? to : from;
            const other = names.get(otherId) ?? 'Unknown';
            const amount = formatCents(amountCents);
            const title =
              amountCents === 0
                ? `You and ${other} are even`
                : from === viewerId
                  ? `You pay ${other} ${amount}`
                  : `${other} pays you ${amount}`;
            return [{ key: JSON.stringify([viewerId, otherId]), title }];
          }),
        );
        return (
          <section key={uid} aria-label={label}>
            <h2 className="section-title">{label}</h2>
            {rows.length ? (
              <Card>
                <ListGroup>
                  {rows.map(({ key, title }) => (
                    <ListRow key={key} title={title} />
                  ))}
                </ListGroup>
              </Card>
            ) : (
              <p className="empty">No shared order debts to settle.</p>
            )}
          </section>
        );
      })}
      {incomplete && (
        <p className="hint">Some shared orders couldn&apos;t be included in your balances.</p>
      )}
    </>
  );
}
