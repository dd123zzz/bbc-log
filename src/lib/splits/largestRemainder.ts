/** Splits integer units by integer weights, breaking ties by input order. */
export function largestRemainder(total: number, weights: readonly number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new RangeError('Total must be a nonnegative safe integer');
  }
  if (weights.some((weight) => !Number.isSafeInteger(weight) || weight < 0)) {
    throw new RangeError('Weights must be nonnegative safe integers');
  }
  if (total === 0) return weights.map(() => 0);

  // Compare exact integer remainders so a floating-point error cannot break a tie.
  const exactWeights = weights.map((weight) => BigInt(weight));
  const weightSum = exactWeights.reduce((sum, weight) => sum + weight, 0n);
  if (weightSum === 0n) throw new RangeError('A positive total needs a positive weight');

  const exactTotal = BigInt(total);
  const shares = exactWeights.map((weight, index) => {
    const numerator = exactTotal * weight;
    return { index, units: Number(numerator / weightSum), remainder: numerator % weightSum };
  });
  const leftover = total - shares.reduce((sum, share) => sum + share.units, 0);
  const ranked = [...shares].sort((a, b) => {
    if (a.remainder === b.remainder) return a.index - b.index;
    return a.remainder > b.remainder ? -1 : 1;
  });
  for (const share of ranked.slice(0, leftover)) share.units++;
  return shares.map((share) => share.units);
}
