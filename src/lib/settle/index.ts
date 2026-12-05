import type { WriteOp } from '../../data/repo.ts';
import type { Cents } from '../../types.ts';
import type { Order, Payment } from '../orders/types.ts';
import { personShares } from '../splits/index.ts';
import { arrayUnion } from '../writes/ops.ts';

interface Transfer {
  from: string;
  to: string;
  amountCents: Cents;
}

interface Balance {
  person: string;
  amountCents: Cents;
}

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
  return [
    {
      kind: 'update',
      path: `orders/${order.id}`,
      fields: { payments: arrayUnion(payment) },
    },
  ];
}
