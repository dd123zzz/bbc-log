import { describe, expect, it } from 'vitest';
import { formatCents, formatGrams, formatPerGram } from './index.ts';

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
});
