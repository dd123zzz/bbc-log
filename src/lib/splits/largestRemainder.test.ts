import { describe, expect, it } from 'vitest';
import { largestRemainder } from './largestRemainder.ts';

describe('largestRemainder', () => {
  it('gives leftover units to the largest remainders', () => {
    expect(largestRemainder(12, [2, 3, 0])).toEqual([5, 7, 0]);
    expect(largestRemainder(3, [1, 2, 1])).toEqual([1, 1, 1]);
  });

  it('breaks exact ties in input order', () => {
    expect(largestRemainder(2000, [1, 1, 1])).toEqual([667, 667, 666]);
    expect(largestRemainder(3000, [667, 667, 666])).toEqual([1001, 1000, 999]);
  });

  it('keeps integer products exact near the safe integer limit', () => {
    const total = Number.MAX_SAFE_INTEGER;
    const lowerHalf = Math.floor(total / 2);
    expect(largestRemainder(total, [total, total])).toEqual([lowerHalf + 1, lowerHalf]);
  });

  it('handles a zero total and rejects invalid inputs', () => {
    expect(largestRemainder(0, [])).toEqual([]);
    expect(largestRemainder(0, [0, 0])).toEqual([0, 0]);
    expect(() => largestRemainder(1, [0, 0])).toThrow(RangeError);
    expect(() => largestRemainder(1.5, [1])).toThrow(RangeError);
    expect(() => largestRemainder(1, [-1])).toThrow(RangeError);
  });
});
