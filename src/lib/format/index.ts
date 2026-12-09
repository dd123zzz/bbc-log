import type { DateKey } from '../../types.ts';

export function formatCents(c: number): string {
  const abs = Math.abs(Math.round(c));
  const neg = c < 0 && abs !== 0;
  const dollars = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const cents = String(abs % 100).padStart(2, '0');
  return `${neg ? '-' : ''}$${dollars}.${cents}`;
}

export function formatGrams(g: number): string {
  return `${g.toFixed(1)} g`;
}

export function formatPerGram(cents: number): string {
  return `$${(Math.round(cents * 10) / 1000).toFixed(3)}/g`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * "Oct 26" when the date is in the same year as `today`, otherwise "Oct 26, 2025".
 * Parses the YYYY-MM-DD parts directly (no Date, no locale, no time zone). Malformed input is returned as is.
 */
export function formatRoastDate(date: DateKey, today: DateKey): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  if (!m || month === undefined) return date;
  const day = Number(m[3]);
  // Date.UTC rolls an impossible day (Feb 31) into the next month, so a mismatch means invalid.
  if (new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, day)).getUTCDate() !== day) return date;
  return m[1] === today.slice(0, 4) ? `${month} ${day}` : `${month} ${day}, ${m[1]}`;
}

const plural = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;

/** Plain-language roast age: "Roasted today", "12 days off roast", or "Roasts in 3 days" for a future date. */
export function daysOffRoast(days: number): string {
  if (days === 0) return 'Roasted today';
  if (days === -1) return 'Roasts tomorrow';
  if (days < 0) return `Roasts in ${-days} days`;
  return `${plural(days)} off roast`;
}

/** Roast age on the day a portion went into the freezer. */
export function daysAtFreezing(days: number): string {
  if (days === 0) return 'frozen on roast day';
  if (days < 0) return 'frozen before roast date';
  return `frozen at ${plural(days)}`;
}
