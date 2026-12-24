import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { basisPoints } from './basis-points.js';
import { errorCodeSchema, jobTypeSchema } from './codes.js';
import { currencySchema } from './currency.js';
import { ValueError } from './errors.js';
import { jobIdSchema, newId, tillIdSchema, type JobId, type TillId } from './ids.js';
import {
  addMoney,
  money,
  moneySchema,
  negateMoney,
  nonNegativeMoney,
  nonNegativeMoneySchema,
  subtractMoney,
} from './money.js';
import { openEnum } from './open-enum.js';
import { quantityMilli } from './quantity.js';
import { nowTimestamp, timestampSchema, toTimestamp } from './timestamp.js';

const MAX = Number.MAX_SAFE_INTEGER;

describe('quantityMilli (spec 0006, AC-14)', () => {
  it.each([1, 1234, -1500, MAX])('accepts %s', (value) => {
    expect(quantityMilli(value)).toBe(value);
  });

  it('refuses zero, a fraction and a number past the safe range', () => {
    expect(() => quantityMilli(0)).toThrow('must not be zero');
    for (const bad of [1.5, MAX + 1, Number.NaN]) expect(() => quantityMilli(bad)).toThrow('safe integer');
  });
});

describe('basisPoints (spec 0006, AC-14)', () => {
  it.each([0, 750, 10_000])('accepts %s', (value) => {
    expect(basisPoints(value)).toBe(value);
  });

  it.each([-1, 10_001, 7.5, Number.NaN])('refuses %s', (value) => {
    expect(() => basisPoints(value)).toThrow(ValueError);
  });
});

describe('Money', () => {
  it('accepts the full safe range and rejects the rest', () => {
    expect(moneySchema.safeParse(MAX).success).toBe(true);
    expect(moneySchema.safeParse(-MAX).success).toBe(true);
    for (const bad of [MAX + 1, 1.5, '100', Number.NaN]) {
      expect(moneySchema.safeParse(bad).success).toBe(false);
    }
  });

  it('does checked arithmetic', () => {
    expect(addMoney(money(1), money(2))).toBe(3);
    expect(() => addMoney(money(MAX), money(1))).toThrow(ValueError);
    expect(negateMoney(money(5))).toBe(-5);
    expect(Object.is(negateMoney(money(0)), 0)).toBe(true);
  });

  it('keeps NonNegativeMoney at or above zero', () => {
    expect(nonNegativeMoneySchema.safeParse(0).success).toBe(true);
    expect(nonNegativeMoneySchema.safeParse(-1).success).toBe(false);
    expect(() => nonNegativeMoney(-1)).toThrow(ValueError);
  });
});

describe('Money edges (AC-4)', () => {
  it('throws when a subtraction goes below the safe range', () => {
    expect(subtractMoney(money(5), money(7))).toBe(-2);
    expect(() => subtractMoney(money(-MAX), money(1))).toThrow(ValueError);
  });

  it('throws when an addition goes below the safe range', () => {
    expect(() => addMoney(money(-MAX), money(-1))).toThrow(ValueError);
  });

  it('negates the extremes of the range without leaving it', () => {
    expect(negateMoney(money(MAX))).toBe(-MAX);
    expect(negateMoney(money(-MAX))).toBe(MAX);
  });

  it('refuses to build money from a fraction, NaN or infinity', () => {
    for (const bad of [0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => money(bad)).toThrow(ValueError);
    }
  });

  it('reports the out of range code on the ValueError', () => {
    let code: string | undefined;
    try {
      money(MAX + 1);
    } catch (reason) {
      if (reason instanceof ValueError) code = reason.code;
    }
    expect(code).toBe('money_out_of_range');
  });
});

describe('IDs', () => {
  const v7 = '01890a5d-ac96-774b-bcce-b302099a8057';

  it('accepts only lowercase hyphenated UUIDv7', () => {
    expect(tillIdSchema.safeParse(v7).success).toBe(true);
    for (const bad of [
      '01890a5d-ac96-474b-bcce-b302099a8057',
      v7.toUpperCase(),
      v7.replaceAll('-', ''),
      `{${v7}}`,
      `urn:uuid:${v7}`,
    ]) {
      expect(tillIdSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('generates valid, distinct IDs', () => {
    const a = newId(jobIdSchema);
    const b = newId(jobIdSchema);
    expect(jobIdSchema.safeParse(a).success).toBe(true);
    expect(a).not.toBe(b);
  });

  it('keeps ID kinds apart at compile time', () => {
    const till: TillId = newId(tillIdSchema);
    const takesJob = (id: JobId) => id;
    // @ts-expect-error a TillId is not a JobId
    takesJob(till);
    expect(till).toBeTypeOf('string');
  });
});

describe('Timestamp', () => {
  it('accepts exactly the wire format', () => {
    expect(timestampSchema.safeParse('2026-12-21T10:15:30.123Z').success).toBe(true);
    expect(toTimestamp(new Date(0))).toBe('1970-01-01T00:00:00.000Z');
  });

  it('rejects other shapes', () => {
    for (const bad of [
      '2026-12-21T10:15:30Z',
      '2026-12-21T10:15:30.1234Z',
      '2026-12-21T10:15:30.123+01:00',
      '2026-12-31T23:59:60.000Z',
      '2026-02-30T10:15:30.123Z',
      '0000-01-01T00:00:00.000Z',
    ]) {
      expect(timestampSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('Timestamp sources (AC-6)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('formats the current instant in the wire format', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-21T10:15:30.120Z'));

    expect(nowTimestamp()).toBe('2026-12-21T10:15:30.120Z');
  });

  it('pads whole seconds to three fraction digits', () => {
    expect(toTimestamp(new Date('2026-01-02T03:04:05Z'))).toBe('2026-01-02T03:04:05.000Z');
  });

  it('accepts the last day of a leap year February and rejects it otherwise', () => {
    expect(timestampSchema.safeParse('2028-02-29T00:00:00.000Z').success).toBe(true);
    expect(timestampSchema.safeParse('2026-02-29T00:00:00.000Z').success).toBe(false);
  });
});

describe('Open and closed enums (AC-9)', () => {
  const method = openEnum('ProbeMethod', 'sync', ['cash', 'card'], z.registry());

  it('parses a known value of an open enum', () => {
    expect(method.parse('cash')).toBe('cash');
  });

  it('keeps an unknown value of an open enum as the raw string, so it round trips', () => {
    const parsed = method.parse('voucher');

    expect(parsed).toBe('voucher');
    expect(JSON.parse(JSON.stringify(parsed))).toBe('voucher');
  });

  it('still rejects a value that is not a string', () => {
    expect(method.safeParse(3).success).toBe(false);
  });

  it('rejects an unknown value of a closed enum', () => {
    expect(z.enum(['cash', 'card']).safeParse('voucher').success).toBe(false);
  });
});

describe('Currency and codes', () => {
  it('validates codes and digits', () => {
    expect(currencySchema.safeParse({ code: 'NGN', minorUnitDigits: 2 }).success).toBe(true);
    expect(currencySchema.safeParse({ code: 'ngn', minorUnitDigits: 2 }).success).toBe(false);
    expect(currencySchema.safeParse({ code: 'NGN', minorUnitDigits: 5 }).success).toBe(false);
    expect(errorCodeSchema.safeParse('invalid_job_header').success).toBe(true);
    expect(jobTypeSchema.safeParse('Sales').success).toBe(false);
  });
});
