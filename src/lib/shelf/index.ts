import type { Bag, DateKey } from '../../types.ts';
import { daysAtFreezing, daysOffRoast } from '../format/index.ts';
import { isActive } from '../inventory/index.ts';

export type AgeBand = 'rest' | 'peak' | 'past';

/** Resting 0-7 days, peak 8-45, past peak 46+. Negative days (future roast) count as resting. */
export function roastAgeBand(days: number): AgeBand {
  if (days <= 7) return 'rest';
  if (days <= 45) return 'peak';
  return 'past';
}

export const AGE_BAND_LABEL: Record<AgeBand, string> = {
  rest: 'Resting',
  peak: 'Peak',
  past: 'Past peak',
};

const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** "Peak · 44 days off roast". With `frozen`, the age is the one at freezing: "Peak · frozen at 12 days". */
export function ageChipLabel(days: number, variant: 'roast' | 'frozen' = 'roast'): string {
  const phrase = variant === 'frozen' ? daysAtFreezing(days) : lowerFirst(daysOffRoast(days));
  return `${AGE_BAND_LABEL[roastAgeBand(days)]} · ${phrase}`;
}

function byRoastDesc(a: Bag, b: Bag): number {
  if (a.roastDate === b.roastDate) return (b.seq ?? 0) - (a.seq ?? 0);
  if (a.roastDate === null) return 1;
  if (b.roastDate === null) return -1;
  return a.roastDate < b.roastDate ? 1 : -1;
}

/** Active bags sorted by roast date (newest first, undated last); finished (or archived) bags after. */
export function groupBags(bags: Bag[]): { active: Bag[]; finished: Bag[] } {
  const active: Bag[] = [];
  const finished: Bag[] = [];
  for (const b of bags) (isActive(b) ? active : finished).push(b);
  return { active: active.sort(byRoastDesc), finished: finished.sort(byRoastDesc) };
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
