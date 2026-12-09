import type { Bag, DateKey } from '../../types.ts';
import { daysAtFreezing, daysOffRoast } from '../format/index.ts';
import { isActive, isOnHand } from '../inventory/index.ts';

export type AgeBand = 'rest' | 'peak' | 'past';

/** A bag's hand-entered peak window. Each field is the day off roast when that band starts. */
export interface PeakWindow {
  peakFromDays?: number;
  pastPeakFromDays?: number;
}

export const AGE_BAND_LABEL: Record<AgeBand, string> = {
  rest: 'Resting',
  peak: 'Peak',
  past: 'Past peak',
};

/**
 * The band for a bag at `days` off roast, from its own window. From the day past peak starts it's
 * past; else from the day peak starts it's peak; else it's resting when peak is set. A window that
 * defines no band for `days` (nothing set, or only past peak set and not reached yet) gives null.
 * A future roast (negative days) is resting when peak is set.
 */
export function ageBand(days: number, peakWindow: PeakWindow = {}): AgeBand | null {
  const { peakFromDays, pastPeakFromDays } = peakWindow;
  if (pastPeakFromDays !== undefined && days >= pastPeakFromDays) return 'past';
  if (peakFromDays !== undefined) return days >= peakFromDays ? 'peak' : 'rest';
  return null;
}

/**
 * The fixed window every bag used before per-bag windows: resting to day 7, peak 8-45, past peak
 * from 46. Only for call sites that don't have a bag's own window yet.
 */
export const LEGACY_PEAK_WINDOW: Required<PeakWindow> = { peakFromDays: 8, pastPeakFromDays: 46 };

/** @deprecated Fixed-window band. Use `ageBand` with the bag's own window. */
export function roastAgeBand(days: number): AgeBand {
  return ageBand(days, LEGACY_PEAK_WINDOW) ?? 'rest';
}

const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * "Peak · 44 days off roast", or just "44 days off roast" when the window defines no band. With
 * `variant: 'frozen'` the age is the one at freezing: "Peak · frozen at 12 days".
 */
export function ageChipLabel(
  days: number,
  variant: 'roast' | 'frozen' = 'roast',
  peakWindow: PeakWindow = {},
): string {
  const band = ageBand(days, peakWindow);
  if (variant === 'frozen') {
    const phrase = daysAtFreezing(days);
    return band === null ? upperFirst(phrase) : `${AGE_BAND_LABEL[band]} · ${phrase}`;
  }
  const phrase = daysOffRoast(days);
  return band === null ? phrase : `${AGE_BAND_LABEL[band]} · ${lowerFirst(phrase)}`;
}

function byRoastDesc(a: Bag, b: Bag): number {
  if (a.roastDate === b.roastDate) return (b.seq ?? 0) - (a.seq ?? 0);
  if (a.roastDate === null) return 1;
  if (b.roastDate === null) return -1;
  return a.roastDate < b.roastDate ? 1 : -1;
}

function byRoastAsc(a: Bag, b: Bag): number {
  if (a.roastDate === b.roastDate) return (a.seq ?? 0) - (b.seq ?? 0);
  if (a.roastDate === null) return 1;
  if (b.roastDate === null) return -1;
  return a.roastDate < b.roastDate ? -1 : 1;
}

/**
 * Bags on hand only: in-transit bags are left out. Active bags are sorted oldest roast first
 * (ties by seq, undated last); finished (or archived) bags come after, newest roast first.
 */
export function groupBags(bags: Bag[]): { active: Bag[]; finished: Bag[] } {
  const active: Bag[] = [];
  const finished: Bag[] = [];
  for (const b of bags) {
    if (!isOnHand(b)) continue;
    (isActive(b) ? active : finished).push(b);
  }
  return { active: active.sort(byRoastAsc), finished: finished.sort(byRoastDesc) };
}

/** Calendar date in a time zone as YYYY-MM-DD. */
export function dateKeyInZone(date: Date, timeZone: string): DateKey {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}
