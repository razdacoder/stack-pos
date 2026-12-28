import { describe, expect, it } from 'vitest';
import { forwardedHeaders } from './forward';

// covers: spec 0009 AC-7 (the API counts sign in tries per caller) and AC-10 (it sees where a change came from).
const sent = (headers: Record<string, string>, trustProxy: boolean) =>
  forwardedHeaders({ header: (name) => headers[name] ?? null, address: '10.0.0.9', trustProxy });

describe('the headers a call to the API carries', () => {
  it('passes the session and the origin on, and nothing else', () => {
    const headers = { cookie: 'sid=1', origin: 'https://shop.test', 'sec-fetch-site': 'same-origin', referer: 'x' };
    expect(sent(headers, false)).toEqual({
      cookie: 'sid=1',
      origin: 'https://shop.test',
      'sec-fetch-site': 'same-origin',
      'x-forwarded-for': '10.0.0.9',
    });
  });

  it('ignores an address the caller made up, and with our proxy takes only the entry it added', () => {
    const headers = { 'x-forwarded-for': '1.1.1.1, 41.58.0.7' };
    expect(sent(headers, false)['x-forwarded-for']).toBe('10.0.0.9');
    expect(sent(headers, true)['x-forwarded-for']).toBe('41.58.0.7');
    expect(sent({}, true)['x-forwarded-for']).toBe('10.0.0.9');
  });
});
