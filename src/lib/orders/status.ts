import type { MonthKey, Order } from '../../types.ts';
import { monthKeyOf } from '../dates/index.ts';

export { isOnHand } from '../inventory/index.ts';

/** The seller shown for an order: the trimmed seller, else the title (orders saved before sellers). */
export function orderSeller(order: Pick<Order, 'seller' | 'title'>): string {
  const seller = typeof order.seller === 'string' ? order.seller.trim() : '';
  return seller || order.title;
}

/** Orders without a status were saved before receiving existed, so they count as received. */
export function isReceived(order: Pick<Order, 'status'>): boolean {
  return order.status !== 'ordered';
}

/** The month a bag counts as purchased: when it was received, else the order's month. */
export function orderPurchasedMonth(
  order: Pick<Order, 'status' | 'receivedOn' | 'date'>,
): MonthKey {
  return monthKeyOf(isReceived(order) && order.receivedOn ? order.receivedOn : order.date);
}
