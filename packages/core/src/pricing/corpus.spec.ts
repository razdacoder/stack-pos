// The golden corpus (spec 0006, AC-1 and AC-17): every case in fixtures/pricing/*.json must price exactly as
// recorded. A change to engine output fails here until PRICING_RULES_VERSION is bumped and the old cases move to
// fixtures/pricing/v<N>/. The same files can be replayed in the till webview (feature 10's end to end test).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { priceOrder } from './price-order.js';
import { coreContext } from './pricing.spec-helpers.js';
import type { PricedOrder, PricingInput } from './schemas.js';
import { PRICING_RULES_VERSION } from './version.js';

const root = join(import.meta.dirname, '../../fixtures/pricing');
const files = readdirSync(root)
  .filter((file) => file.endsWith('.json'))
  .sort();
const cases = files.map((file) => {
  const parsed = JSON.parse(readFileSync(join(root, file), 'utf8')) as { input: PricingInput; expected: PricedOrder };
  return [file, parsed] as const;
});

describe('pricing golden corpus', () => {
  it('has cases', () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  it.each(cases)('%s prices exactly as recorded', (_file, { input, expected }) => {
    expect(expected.pricingVersion).toBe(PRICING_RULES_VERSION);
    const result = priceOrder(input, coreContext());
    expect(result).toEqual({ ok: true, order: expected });
  });
});

describe('engine purity (AC-1)', () => {
  const dir = import.meta.dirname;
  const sources = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.includes('.spec'));
  it.each(sources)('%s does no float math on amounts', (file) => {
    const text = readFileSync(join(dir, file), 'utf8');
    for (const banned of [
      'Math.round',
      'Math.floor',
      'Math.ceil',
      'toFixed',
      'parseFloat',
      'parseInt',
      'Date',
      'Intl',
    ]) {
      expect(text.includes(banned), `${file} uses ${banned}`).toBe(false);
    }
    const converts = file !== 'rounding.ts' && /\bNumber\(/.test(text);
    expect(converts, `${file} converts with Number(`).toBe(false);
  });
});
