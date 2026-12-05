import type { Bag } from '../../types.ts';

export function bagLabel(b: Bag): string {
  return `${b.roaster} ${b.name}`.trim();
}

export function parseGrams(s: string): number {
  return s.trim() === '' ? NaN : Number(s);
}
