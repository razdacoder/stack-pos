import { describe, expect, it } from 'vitest';
import { allocate } from './allocate.js';

const w = (...weights: number[]) => weights.map((weight, i) => ({ lineNo: i + 1, weight: BigInt(weight) }));

describe('allocate (AC-5)', () => {
  it('splits in proportion with leftover kobo to the largest remainders', () => {
    expect(allocate(1000n, w(3000, 2000, 1000))).toEqual([500n, 333n, 167n]);
  });

  it('breaks ties toward the lower line number', () => {
    expect(allocate(1n, w(100, 100, 100))).toEqual([1n, 0n, 0n]);
    expect(allocate(2n, w(100, 100, 100))).toEqual([1n, 1n, 0n]);
  });

  it('breaks ties by line number, not by the order the lines come in', () => {
    const weights = [3, 1, 2].map((lineNo) => ({ lineNo, weight: 100n }));
    expect(allocate(2n, weights)).toEqual([0n, 1n, 1n]);
  });

  it('gives a line of weight 0 nothing', () => {
    expect(allocate(10n, w(0, 5, 5))).toEqual([0n, 5n, 5n]);
    expect(allocate(1n, w(0, 1, 1))).toEqual([0n, 1n, 0n]);
  });

  it('gives zeros when every weight is 0', () => {
    expect(allocate(0n, w(0, 0))).toEqual([0n, 0n]);
  });

  it('property: shares always sum exactly to the amount and never exceed a weight', () => {
    let state = 7;
    const next = () => {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      return state;
    };
    for (let i = 0; i < 3000; i += 1) {
      const weights = w(...Array.from({ length: 1 + (next() % 6) }, () => next() % 100_000));
      const total = weights.reduce((sum, x) => sum + x.weight, 0n);
      const amount = total === 0n ? 0n : BigInt(next()) % (total + 1n);
      const shares = allocate(amount, weights);
      expect(shares.reduce((sum, s) => sum + s, 0n)).toBe(amount);
      shares.forEach((share, index) => {
        expect(share >= 0n && share <= (weights[index]?.weight ?? 0n)).toBe(true);
      });
    }
  });
});
