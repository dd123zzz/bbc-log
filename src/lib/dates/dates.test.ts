import { describe, expect, it } from 'vitest';
import { addMonths, daysBetween, monthKeyOf, monthsInclusive } from './index.ts';

describe('dates', () => {
  it('daysBetween basics and sign', () => {
    expect(daysBetween('2026-01-01', '2026-01-01')).toBe(0);
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30);
    expect(daysBetween('2026-01-31', '2026-01-01')).toBe(-30);
  });
  it('is DST-safe', () => {
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31);
    expect(daysBetween('2026-10-30', '2026-11-02')).toBe(3);
  });
  it('monthKeyOf', () => {
    expect(monthKeyOf('2026-12-04')).toBe('2026-12');
  });
  it('addMonths across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-05', 24)).toBe('2028-05');
    expect(addMonths('2026-05', -17)).toBe('2024-12');
  });
  it('monthsInclusive', () => {
    expect(monthsInclusive('2026-11', '2027-02')).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(monthsInclusive('2026-05', '2026-05')).toEqual(['2026-05']);
    expect(monthsInclusive('2026-06', '2026-05')).toEqual([]);
  });
});
