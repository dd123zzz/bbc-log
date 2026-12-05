import type { Bag } from '../../types.ts';

export function bagLabel(b: Bag): string {
  return `${b.roaster} ${b.name}`.trim();
}

export function parseGrams(s: string): number {
  return s.trim() === '' ? NaN : Number(s);
}

export function paymentCents(value: string): number {
  const dollars = Number(value);
  const cents = Math.round(dollars * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0 || cents / 100 !== dollars) {
    throw new RangeError('Enter a positive amount in dollars and whole cents');
  }
  return cents;
}
