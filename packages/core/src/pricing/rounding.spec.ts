import { describe, expect, it } from 'vitest';
import { basisPoints } from '../values/basis-points.js';
import { money } from '../values/money.js';
import { percentOf, roundHalfAwayFromZero, toSafeNumber } from './rounding.js';

describe('roundHalfAwayFromZero (AC-2)', () => {
  it.each([
    [5n, 10n, 1n],
    [-5n, 10n, -1n],
    [4n, 10n, 0n],
    [-4n, 10n, 0n],
    [15n, 10n, 2n],
    [-15n, 10n, -2n],
    [24_975n, 1000n, 25n],
    [-24_975n, 1000n, -25n],
    [0n, 7n, 0n],
    [1n, 3n, 0n],
    [2n, 3n, 1n],
  ])('%s / %s rounds to %s', (num, den, expected) => {
    expect(roundHalfAwayFromZero(num, den)).toBe(expected);
  });

  it('refuses a denominator that is not positive', () => {
    expect(() => roundHalfAwayFromZero(1n, 0n)).toThrow('denominator');
    expect(() => roundHalfAwayFromZero(1n, -2n)).toThrow('denominator');
  });

  it('is symmetric: rounding -x is the negative of rounding x', () => {
    for (let num = -2000n; num <= 2000n; num += 7n) {
      for (const den of [2n, 3n, 10n, 1000n, 10_750n]) {
        expect(roundHalfAwayFromZero(-num, den)).toBe(-roundHalfAwayFromZero(num, den));
      }
    }
  });
});

describe('percentOf and range (AC-12)', () => {
  it('takes basis points of an amount with the same rounding', () => {
    expect(percentOf(money(333), basisPoints(750))).toBe(25);
    expect(percentOf(money(-333), basisPoints(750))).toBe(-25);
    expect(percentOf(money(100_000), basisPoints(1000))).toBe(10_000);
  });

  it('refuses a number outside the safe range', () => {
    expect(toSafeNumber(9_007_199_254_740_991n)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => toSafeNumber(9_007_199_254_740_992n)).toThrow('safe integer');
    expect(toSafeNumber(-9_007_199_254_740_991n)).toBe(-Number.MAX_SAFE_INTEGER);
    expect(() => toSafeNumber(-9_007_199_254_740_992n)).toThrow('safe integer');
  });
});
