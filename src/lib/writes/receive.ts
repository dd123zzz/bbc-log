import type { WriteOp } from '../../data/repo.ts';
import type { Bag, DateKey, Order, Settings } from '../../types.ts';
import { isDateKey, monthKeyOf } from '../dates/index.ts';
import { isReceived } from '../orders/status.ts';
import { deleteField } from './ops.ts';
import { bagPath } from './paths.ts';
import { checkPeakWindow, isUsed, peakDays, UsageError } from './usage.ts';

export class ReceiveError extends UsageError {
  constructor(message: string) {
    super(message);
    this.name = 'ReceiveError';
  }
}

/** Optional details for one bag when its order is received. `undefined` leaves a field alone. */
export interface ReceiveBagInput {
  roastDate?: DateKey | null;
  /** A number sets the field and `null` removes it. */
  peakFromDays?: number | null;
  pastPeakFromDays?: number | null;
}

export interface ReceiveInput {
  receivedOn: DateKey;
  /** Per-bag details, keyed by bag ID. Every key must be one of this order's bags. */
  bags?: Record<string, ReceiveBagInput>;
}

type AccessOpts = { access?: Pick<Settings, 'accessRevision'> };

const orderBags = (order: Order, bags: readonly Bag[]): Bag[] =>
  bags.filter((bag) => bag.orderRef?.orderId === order.id);

/**
 * An order edit changes `status`, so the rules need the next edit revision, the owner's current
 * access revision, and viewer grants present on the stored order.
 */
function orderEditFields(order: Order, opts?: AccessOpts): Record<string, unknown> {
  return {
    editRevision: (order.editRevision ?? 0) + 1,
    accessRevision: opts?.access?.accessRevision ?? order.accessRevision ?? 0,
    ...(order.viewerGrants === undefined ? { viewerGrants: [] } : {}),
  };
}

/**
 * Mark an order received: one batch with the order update plus one update for each of the owner's
 * bags from it. Each bag leaves transit, counts as purchased in the month received, and takes any
 * roast date or peak window supplied. Throws, writing nothing, if the order is already received,
 * the date is invalid, or a peak window is invalid.
 */
export function receiveOrderOps(
  uid: string,
  order: Order,
  bags: readonly Bag[],
  input: ReceiveInput,
  opts?: AccessOpts,
): WriteOp[] {
  if (isReceived(order)) throw new ReceiveError('This order is already received');
  if (!isDateKey(input.receivedOn)) {
    throw new ReceiveError('Enter a valid received date in YYYY-MM-DD format');
  }
  const mine = orderBags(order, bags);
  const byId = new Map(mine.map((bag) => [bag.id, bag]));
  for (const id of Object.keys(input.bags ?? {})) {
    if (!byId.has(id)) throw new ReceiveError('Unknown bag ' + id);
  }
  const purchased = monthKeyOf(input.receivedOn);
  const bagOps = mine.map((bag): WriteOp => {
    const detail = input.bags?.[bag.id] ?? {};
    const fields: Record<string, unknown> = { inTransit: deleteField(), purchased };
    if (detail.roastDate !== undefined) {
      if (detail.roastDate !== null && !isDateKey(detail.roastDate)) {
        throw new ReceiveError('Enter a valid roast date in YYYY-MM-DD format');
      }
      fields.roastDate = detail.roastDate;
    }
    const peakInput = peakDays(detail.peakFromDays);
    const pastInput = peakDays(detail.pastPeakFromDays);
    checkPeakWindow(
      peakInput === undefined ? (bag.peakFromDays ?? null) : peakInput,
      pastInput === undefined ? (bag.pastPeakFromDays ?? null) : pastInput,
    );
    if (peakInput !== undefined) fields.peakFromDays = peakInput ?? deleteField();
    if (pastInput !== undefined) fields.pastPeakFromDays = pastInput ?? deleteField();
    return { kind: 'update', path: bagPath(uid, bag.id), fields };
  });
  return [
    {
      kind: 'update',
      path: 'orders/' + order.id,
      fields: { status: 'received', receivedOn: input.receivedOn, ...orderEditFields(order, opts) },
    },
    ...bagOps,
  ];
}

/**
 * Reverse receiving in one batch: the order goes back to Ordered and its bags back in transit,
 * counted in the order's month again. Throws, writing nothing, if the order isn't received or any
 * of its bags has been used or frozen.
 */
export function unreceiveOrderOps(
  uid: string,
  order: Order,
  bags: readonly Bag[],
  opts?: AccessOpts,
): WriteOp[] {
  if (!isReceived(order)) throw new ReceiveError('This order is not received');
  // Orders from before Stage 8 have no received date. Undoing would move their bags' spend month.
  if (!order.receivedOn) throw new ReceiveError('This order has no received date to undo');
  const mine = orderBags(order, bags);
  if (mine.some(isUsed)) {
    throw new ReceiveError('A bag from this order has already been used or frozen');
  }
  const purchased = monthKeyOf(order.date);
  return [
    {
      kind: 'update',
      path: 'orders/' + order.id,
      fields: { status: 'ordered', receivedOn: deleteField(), ...orderEditFields(order, opts) },
    },
    ...mine.map((bag): WriteOp => ({
      kind: 'update',
      path: bagPath(uid, bag.id),
      fields: { inTransit: true, purchased },
    })),
  ];
}
