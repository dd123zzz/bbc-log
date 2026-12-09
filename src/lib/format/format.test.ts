import { describe, expect, it } from 'vitest';
import {
  daysAtFreezing,
  daysOffRoast,
  formatCents,
  formatGrams,
  formatPerGram,
  formatRoastDate,
} from './index.ts';

describe('format', () => {
  it('formatCents', () => {
    expect(formatCents(123456)).toBe('$1,234.56');
    expect(formatCents(0)).toBe('$0.00');
    expect(formatCents(5)).toBe('$0.05');
    expect(formatCents(-500)).toBe('-$5.00');
    expect(formatCents(-0)).toBe('$0.00');
    expect(formatCents(-0.4)).toBe('$0.00');
    expect(formatCents(100000000)).toBe('$1,000,000.00');
  });
  it('formatGrams', () => {
    expect(formatGrams(12.5)).toBe('12.5 g');
    expect(formatGrams(12)).toBe('12.0 g');
  });
  it('formatPerGram', () => {
    expect(formatPerGram(8.7)).toBe('$0.087/g');
    expect(formatPerGram(54)).toBe('$0.540/g');
    expect(formatPerGram(8.75)).toBe('$0.088/g');
    expect(formatPerGram(0.35)).toBe('$0.004/g');
  });
  it('formatRoastDate omits the year only within the current year', () => {
    expect(formatRoastDate('2026-10-26', '2026-12-09')).toBe('Oct 26');
    expect(formatRoastDate('2026-01-05', '2026-12-09')).toBe('Jan 5');
    expect(formatRoastDate('2025-10-26', '2026-12-09')).toBe('Oct 26, 2025');
    expect(formatRoastDate('2025-12-31', '2026-01-01')).toBe('Dec 31, 2025');
    expect(formatRoastDate('2027-02-01', '2026-12-09')).toBe('Feb 1, 2027');
  });
  it('formatRoastDate returns malformed input unchanged', () => {
    expect(formatRoastDate('soon', '2026-12-09')).toBe('soon');
    expect(formatRoastDate('2026-13-01', '2026-12-09')).toBe('2026-13-01');
  });
  it('formatRoastDate rejects impossible days but accepts real edge dates', () => {
    expect(formatRoastDate('2026-02-31', '2026-12-09')).toBe('2026-02-31');
    expect(formatRoastDate('2026-02-29', '2026-12-09')).toBe('2026-02-29');
    expect(formatRoastDate('2026-04-31', '2026-12-09')).toBe('2026-04-31');
    expect(formatRoastDate('2026-05-00', '2026-12-09')).toBe('2026-05-00');
    expect(formatRoastDate('2026-05-32', '2026-12-09')).toBe('2026-05-32');
    expect(formatRoastDate('2028-02-29', '2028-12-09')).toBe('Feb 29');
    expect(formatRoastDate('2026-12-31', '2026-12-09')).toBe('Dec 31');
  });
  it('daysOffRoast', () => {
    expect(daysOffRoast(0)).toBe('Roasted today');
    expect(daysOffRoast(1)).toBe('1 day off roast');
    expect(daysOffRoast(2)).toBe('2 days off roast');
    expect(daysOffRoast(44)).toBe('44 days off roast');
    expect(daysOffRoast(-1)).toBe('Roasts tomorrow');
    expect(daysOffRoast(-3)).toBe('Roasts in 3 days');
  });
  it('daysAtFreezing', () => {
    expect(daysAtFreezing(0)).toBe('frozen on roast day');
    expect(daysAtFreezing(1)).toBe('frozen at 1 day');
    expect(daysAtFreezing(12)).toBe('frozen at 12 days');
    expect(daysAtFreezing(-2)).toBe('frozen before roast date');
  });
});
