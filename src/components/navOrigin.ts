/** Where a bag page was opened from, carried in router location state. */
export interface BagOriginState {
  from: 'freezer' | 'orders';
}

/** Location state for a link to a bag opened from the Freezer. */
export const FROM_FREEZER: BagOriginState = { from: 'freezer' };

/** Location state for a link to a bag opened from its order. */
export const FROM_ORDERS: BagOriginState = { from: 'orders' };

const originOf = (state: unknown): unknown =>
  typeof state === 'object' && state !== null ? (state as { from?: unknown }).from : undefined;

/** True when a bag page was opened from the Freezer; any other (or missing) state means Shelf. */
export function openedFromFreezer(state: unknown): boolean {
  return originOf(state) === 'freezer';
}

/** True when a bag page was opened from its order's detail page. */
export function openedFromOrders(state: unknown): boolean {
  return originOf(state) === 'orders';
}

/**
 * The tab to highlight for a path. A bag page highlights the tab it was opened from (Freezer,
 * or Orders from an order's page; otherwise Shelf), `/balances`
 * belongs to Orders, and `/import` to Settings. Other paths match their own tab by prefix.
 */
export function activeTabPath(
  pathname: string,
  state: unknown,
  tabs: readonly string[],
): string | null {
  if (pathname === '/bag' || pathname.startsWith('/bag/')) {
    if (openedFromFreezer(state)) return '/freezer';
    return openedFromOrders(state) ? '/orders' : '/shelf';
  }
  if (pathname === '/balances' || pathname.startsWith('/balances/')) return '/orders';
  if (pathname === '/import' || pathname.startsWith('/import/')) return '/settings';
  return tabs.find((t) => pathname === t || pathname.startsWith(`${t}/`)) ?? null;
}
