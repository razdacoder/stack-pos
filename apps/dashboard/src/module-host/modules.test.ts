import { describe, expect, it } from 'vitest';
import { moduleKeyOf } from './modules';

describe('moduleKeyOf', () => {
  it('reads the module key from the first path segment', () => {
    expect(moduleKeyOf('/alpha')).toBe('alpha');
    expect(moduleKeyOf('/alpha/reports/daily')).toBe('alpha');
    expect(moduleKeyOf('/')).toBe('');
  });
});
