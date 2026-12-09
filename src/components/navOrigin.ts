/** Where a bag page was opened from, carried in router location state. */
export interface BagOriginState {
  from: 'freezer';
}

/** Location state for a link to a bag opened from the Freezer. */
export const FROM_FREEZER: BagOriginState = { from: 'freezer' };

/** True when a bag page was opened from the Freezer; any other (or missing) state means Shelf. */
export function openedFromFreezer(state: unknown): boolean {
  return (
    typeof state === 'object' && state !== null && (state as { from?: unknown }).from === 'freezer'
  );
}

/**
 * The tab to highlight for a path. A bag page highlights the tab it was opened from, `/balances`
 * belongs to Orders, and `/import` to Settings. Other paths match their own tab by prefix.
 */
export function activeTabPath(
  pathname: string,
  state: unknown,
  tabs: readonly string[],
): string | null {
  if (pathname === '/bag' || pathname.startsWith('/bag/')) {
    return openedFromFreezer(state) ? '/freezer' : '/shelf';
  }
  if (pathname === '/balances' || pathname.startsWith('/balances/')) return '/orders';
  if (pathname === '/import' || pathname.startsWith('/import/')) return '/settings';
  return tabs.find((t) => pathname === t || pathname.startsWith(`${t}/`)) ?? null;
}
