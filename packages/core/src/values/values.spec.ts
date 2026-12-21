import { describe, expect, it } from 'vitest';
import { errorCodeSchema, jobTypeSchema } from './codes.js';
import { currencySchema } from './currency.js';
import { ValueError } from './errors.js';
import { jobIdSchema, newId, tillIdSchema, type JobId, type TillId } from './ids.js';
import { addMoney, money, moneySchema, negateMoney, nonNegativeMoney, nonNegativeMoneySchema } from './money.js';
import { timestampSchema, toTimestamp } from './timestamp.js';

const MAX = Number.MAX_SAFE_INTEGER;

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

describe('Currency and codes', () => {
  it('validates codes and digits', () => {
    expect(currencySchema.safeParse({ code: 'NGN', minorUnitDigits: 2 }).success).toBe(true);
    expect(currencySchema.safeParse({ code: 'ngn', minorUnitDigits: 2 }).success).toBe(false);
    expect(currencySchema.safeParse({ code: 'NGN', minorUnitDigits: 5 }).success).toBe(false);
    expect(errorCodeSchema.safeParse('invalid_job_header').success).toBe(true);
    expect(jobTypeSchema.safeParse('Sales').success).toBe(false);
  });
});
