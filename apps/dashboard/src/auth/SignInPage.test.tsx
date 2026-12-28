// @vitest-environment jsdom
// covers: spec 0009 AC-5 (signing in) and AC-7 (what a refused sign in says).
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ApiAnswer } from '../server/answer';
import { fillInJsdom, press, show, type } from '../shared/testing';
import { SignInPage } from './SignInPage';

beforeAll(fillInJsdom);
afterEach(cleanup);

describe('the sign in page', () => {
  it('AC-5: keeps the email and empties the password after a refusal, and goes on once it is right', async () => {
    const answers: ApiAnswer<unknown>[] = [
      { ok: false, code: 'credentials_invalid', message: '' },
      { ok: false, code: 'too_many_requests', message: '' },
      { ok: true, data: null },
    ];
    const signIn = vi.fn<() => Promise<ApiAnswer<unknown>>>(async () => answers.shift() ?? { ok: true, data: null });
    const onSignedIn = vi.fn<() => Promise<void>>(async () => {});
    show(<SignInPage signIn={signIn} onSignedIn={onSignedIn} />);

    await press('Sign in');
    expect(signIn).not.toHaveBeenCalled();
    type(/^Email/, 'ada@shop.test');
    type(/^Password/, 'wrong');
    await press('Sign in');
    expect(screen.getByText('This email and password do not match.')).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>(/^Email/).value).toBe('ada@shop.test');
    expect(screen.getByLabelText<HTMLInputElement>(/^Password/).value).toBe('');

    type(/^Password/, 'right');
    await press('Sign in');
    expect(screen.getByText(/Too many tries/)).toBeTruthy();
    type(/^Password/, 'right');
    await press('Sign in');
    expect(onSignedIn).toHaveBeenCalledOnce();
  });
});
