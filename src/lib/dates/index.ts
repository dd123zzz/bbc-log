import type { DateKey, MonthKey } from '../../types.ts';

function parseUtc(d: DateKey): number {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isDateKey(value: unknown): value is DateKey {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    new Date(value + 'T00:00:00Z').toJSON()?.slice(0, 10) === value
  );
}

export function daysBetween(a: DateKey, b: DateKey): number {
  return Math.round((parseUtc(b) - parseUtc(a)) / 86_400_000);
}

export function monthKeyOf(d: DateKey): MonthKey {
  return d.slice(0, 7);
}

export function addMonths(m: MonthKey, n: number): MonthKey {
  const [y, mo] = m.split('-').map(Number);
  const idx = y * 12 + (mo - 1) + n;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}`;
}

export function monthsInclusive(from: MonthKey, to: MonthKey): MonthKey[] {
  const out: MonthKey[] = [];
  for (let m = from; m <= to; m = addMonths(m, 1)) out.push(m);
  return out;
}
