import { describe, expect, it } from 'vitest';
import type { ApiFailure } from './modules-api';
import { refusalMessage } from './refusal';

const failure = (code: string, extra: Partial<ApiFailure> = {}): ApiFailure => ({
  ok: false,
  status: 409,
  code,
  message: 'raw message',
  ...extra,
});

describe('refusalMessage', () => {
  it('explains the primary module and open orders refusals', () => {
    expect(refusalMessage('Alpha', failure('primary_module'))).toBe(
      "Alpha is this business's main module, so it always stays on.",
    );
    expect(refusalMessage('Alpha', failure('module_has_open_orders', { openOrders: 1 }))).toBe(
      'Alpha still has 1 open order. Complete or void them, then try again.',
    );
    expect(refusalMessage('Alpha', failure('module_has_open_orders', { openOrders: 3 }))).toContain('3 open orders');
  });

  it('names the invalid settings fields', () => {
    const message = refusalMessage(
      'Alpha',
      failure('invalid_settings', { status: 422, issues: [{ path: ['limit'], message: 'Too big' }] }),
    );
    expect(message).toBe('Some settings are not valid: limit (Too big).');
  });

  it('falls back to the API message for anything else', () => {
    expect(refusalMessage('Alpha', failure('unknown_module'))).toBe('raw message');
  });
});
