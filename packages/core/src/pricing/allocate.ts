/** One line's weight in an order discount split: its amount left after earlier discounts. */
export interface AllocationWeight {
  readonly lineNo: number;
  /** Never negative. */
  readonly weight: bigint;
}

/**
 * Splits `amount` over lines in proportion to their weights (spec 0006, AC-5). Each share starts at
 * `floor(amount × w / W)`; the leftover kobo go one each to the lines with the largest exact remainders
 * `(amount × w) mod W`, ties to the lower line number. A line of weight 0 gets 0, and the shares always sum to
 * `amount`. When every weight is 0 the amount must be 0 (the caller refuses anything larger first).
 * Returns the shares in the order of `weights`.
 */
export function allocate(amount: bigint, weights: readonly AllocationWeight[]): bigint[] {
  const total = weights.reduce((sum, w) => sum + w.weight, 0n);
  if (total === 0n || amount === 0n) return weights.map(() => 0n);
  const shares = weights.map((w) => (amount * w.weight) / total);
  let leftover = amount - shares.reduce((sum, s) => sum + s, 0n);
  const order = weights
    .map((w, index) => ({ index, lineNo: w.lineNo, remainder: (amount * w.weight) % total, weight: w.weight }))
    .filter((entry) => entry.weight > 0n)
    .toSorted((a, b) => (a.remainder === b.remainder ? a.lineNo - b.lineNo : a.remainder > b.remainder ? -1 : 1));
  for (const entry of order) {
    if (leftover === 0n) break;
    shares[entry.index] = (shares[entry.index] ?? 0n) + 1n;
    leftover -= 1n;
  }
  return shares;
}
