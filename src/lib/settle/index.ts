import type { WriteOp } from '../../data/repo.ts';
import type { Cents, DateKey } from '../../types.ts';
import { formatCents } from '../format/index.ts';
import type { Order, Payment } from '../orders/types.ts';
import { personShares } from '../splits/index.ts';
import { arrayRemove, arrayUnion } from '../writes/ops.ts';
import { MAX_ORDER_PAYMENTS, paymentLimitMessage } from './paymentLimit.ts';

export type Transfer = {
  from: string;
  to: string;
  amountCents: Cents;
};

export type Balance = {
  person: string;
  amountCents: Cents;
};

export function orderNets(order: Order): Record<string, Cents> {
  const nets = new Map(
    Object.entries(personShares(order)).map(([person, share]) => [person, 0 - share.totalCents]),
  );
  for (const { from, to, amountCents } of order.payments) {
    nets.set(from, (nets.get(from) ?? 0) + amountCents);
    if (to !== 'seller') nets.set(to, (nets.get(to) ?? 0) - amountCents);
  }
  return Object.fromEntries(nets);
}

export function totalNets(orders: Order[]): Record<string, Cents> {
  const totals = new Map<string, Cents>();
  for (const order of orders) {
    for (const [person, net] of Object.entries(orderNets(order))) {
      totals.set(person, (totals.get(person) ?? 0) + net);
    }
  }
  return Object.fromEntries(totals);
}

export function settleUp(nets: Record<string, Cents>, order: string[]): Transfer[] {
  const position = new Map(order.map((person, index) => [person, index]));
  const debtors: Balance[] = [];
  const creditors: Balance[] = [];
  for (const [person, net] of Object.entries(nets)) {
    if (net < 0) debtors.push({ person, amountCents: -net });
    if (net > 0) creditors.push({ person, amountCents: net });
  }

  const compare = (a: Balance, b: Balance): number =>
    b.amountCents - a.amountCents ||
    (position.get(a.person) ?? order.length) - (position.get(b.person) ?? order.length);

  const transfers: Transfer[] = [];
  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort(compare);
    creditors.sort(compare);
    const debtor = debtors[0];
    const creditor = creditors[0];
    const amountCents = Math.min(debtor.amountCents, creditor.amountCents);
    transfers.push({ from: debtor.person, to: creditor.person, amountCents });
    debtor.amountCents -= amountCents;
    creditor.amountCents -= amountCents;
    if (debtor.amountCents === 0) debtors.shift();
    if (creditor.amountCents === 0) creditors.shift();
  }
  return transfers;
}

export function recordPaymentOps(order: Order, payment: Payment): WriteOp[] {
  if (payment.from === payment.to)
    throw new RangeError('A payment must go to a different recipient');
  if (!Number.isSafeInteger(payment.amountCents) || payment.amountCents <= 0) {
    throw new RangeError('Payment amount must be positive whole cents');
  }
  if (
    !order.participants.includes(payment.from) ||
    (payment.to !== 'seller' && !order.participants.includes(payment.to))
  ) {
    throw new RangeError('Payment people must be order participants');
  }
  if (order.payments.length >= MAX_ORDER_PAYMENTS) {
    throw new RangeError(paymentLimitMessage(order.title));
  }
  return [
    {
      kind: 'update',
      path: `orders/${order.id}`,
      fields: { payments: arrayUnion(payment) },
    },
  ];
}

export function deletePaymentOps(
  order: Order,
  payment: Payment,
  currentPayments: Payment[],
): WriteOp[] {
  if (!currentPayments.some(({ id }) => id === payment.id)) {
    throw new RangeError('payment already deleted');
  }
  return [
    { kind: 'update', path: 'orders/' + order.id, fields: { payments: arrayRemove(payment) } },
  ];
}

export function orderPairDebts(order: Order): Transfer[] {
  return settleUp(orderNets(order), order.participants);
}

export function pairCapacity(order: Order, from: string, to: string): Cents {
  return (
    orderPairDebts(order).find((debt) => debt.from === from && debt.to === to)?.amountCents ?? 0
  );
}

export interface PairBalance extends Transfer {
  orders: (Transfer & { orderId: string })[];
}

function oldestFirst(orders: Order[]): Order[] {
  return orders.toSorted((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export function pairBalances(orders: Order[], peopleOrder: string[]): PairBalance[] {
  const positions = new Map(peopleOrder.map((person, index) => [person, index]));
  const position = (person: string) => positions.get(person) ?? peopleOrder.length;
  const pairs = new Map<string, PairBalance>();
  for (const order of oldestFirst(orders)) {
    for (const debt of orderPairDebts(order)) {
      let { from, to } = debt;
      if (position(from) > position(to) || (position(from) === position(to) && from > to)) {
        [from, to] = [to, from];
      }
      const key = JSON.stringify([from, to]);
      const pair = pairs.get(key) ?? { from, to, amountCents: 0, orders: [] };
      pair.orders.push({ orderId: order.id, ...debt });
      pair.amountCents += from === debt.from ? debt.amountCents : -debt.amountCents;
      pairs.set(key, pair);
    }
  }
  return [...pairs.values()]
    .map((pair) =>
      pair.amountCents < 0
        ? { ...pair, from: pair.to, to: pair.from, amountCents: -pair.amountCents }
        : pair,
    )
    .sort(
      (a, b) =>
        b.amountCents - a.amountCents ||
        position(a.from) - position(b.from) ||
        position(a.to) - position(b.to),
    );
}

export function pairOverpayMessage(from: string, to: string, max: Cents): string {
  return from + ' can pay ' + to + ' at most ' + formatCents(max) + ' across open orders';
}

export function settlePairOps(
  orders: Order[],
  input: {
    a: string;
    b: string;
    at: DateKey;
    newId: () => string;
    amountCents?: Cents;
    nameOf?: (id: string) => string;
  },
): WriteOp[] {
  const { a, b, at, newId, amountCents, nameOf = (id) => id } = input;
  if (amountCents !== undefined && (!Number.isSafeInteger(amountCents) || amountCents <= 0)) {
    throw new RangeError('Payment amount must be positive whole cents');
  }
  const debts = oldestFirst(orders).flatMap((order) => {
    const debt = orderPairDebts(order).find(
      ({ from, to }) => (from === a && to === b) || (from === b && to === a),
    );
    return debt ? [{ order, debt }] : [];
  });
  if (debts.length === 0) throw new RangeError('This pair has no open debts');

  const { from, to } = debts[0].debt;
  const total = debts.reduce((sum, { debt }) => sum + debt.amountCents, 0);
  if (amountCents !== undefined) {
    if (debts.some(({ debt }) => debt.from !== from)) {
      throw new RangeError('Debts go both ways between these two; settle in full');
    }
    if (amountCents > total) {
      throw new RangeError(pairOverpayMessage(nameOf(from), nameOf(to), total));
    }
  }

  let remaining = amountCents ?? total;
  const ops: WriteOp[] = [];
  for (const { order, debt } of debts) {
    if (remaining === 0) break;
    const cents = Math.min(remaining, debt.amountCents);
    ops.push(
      ...recordPaymentOps(order, {
        id: newId(),
        from: debt.from,
        to: debt.to,
        amountCents: cents,
        at,
      }),
    );
    remaining -= cents;
  }
  return ops;
}
