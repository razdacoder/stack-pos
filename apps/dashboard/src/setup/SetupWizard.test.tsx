// @vitest-environment jsdom
// covers: spec 0009 AC-1 (five steps and a review, nothing sent before it), AC-2 (what a refused setup shows) and AC-3.
import type { SetupStatus } from '@stackpos/core';
import { StackposUiProvider } from '@stackpos/ui';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentPropsWithRef } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ApiAnswer } from '../server/answer';
import { SetupWizard, type SetupActions } from './SetupWizard';
import { StartingPage } from './StartingPage';
import { emptyDraft, readRate, refusedStep, withCurrency } from './wizard';

vi.mock('../shared/RouterLink', () => ({
  RouterLink: ({ children, ...rest }: ComponentPropsWithRef<'a'>) => <a {...rest}>{children}</a>,
}));

beforeAll(() => {
  // Some 400 zones take jsdom seconds to draw.
  vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['Africa/Accra', 'Africa/Lagos']);
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

const setup: SetupStatus = {
  done: false,
  ready: false,
  codeConfigured: true,
  businessTypes: [
    { key: 'one', name: 'First kind', available: true },
    { key: 'two', name: 'Second kind', available: false },
  ],
};
const refused = (code: string) => ({ ok: false as const, code, message: code });
const user = { id: 'u1', name: 'Ada', roleKey: 'owner', permissions: [] };

function open(change: Partial<SetupActions> = {}) {
  const actions = {
    checkCode: vi.fn<SetupActions['checkCode']>(async () => ({ ok: true, data: null })),
    create: vi.fn<SetupActions['create']>(async () => ({ ok: true, data: { user, signedIn: true } })),
    status: vi.fn<SetupActions['status']>(async () => setup),
    ...change,
  };
  const onCreated = vi.fn<() => void>();
  render(
    <StackposUiProvider density="compact" mode="light">
      <SetupWizard setup={setup} actions={actions} onCreated={onCreated} />
    </StackposUiProvider>,
  );
  return { actions, onCreated };
}
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
};
const title = () => screen.getByRole('heading', { level: 1 }).textContent;

async function fillAll() {
  type(/^Setup code/, 'the-setup-code');
  await press('Continue');
  type(/^Business name/, 'Ada Stores');
  await press('Continue');
  type(/^Branch name/, 'Ikeja Mall');
  await press('Continue');
  fireEvent.click(screen.getByRole('radio', { name: /add it on top/ }));
  await press('Continue');
  type(/^Your name/, 'Ada');
  type(/^Email/, ' Ada@Shop.test ');
  type(/^Password/, 'four quiet blue kites');
  type(/^Your till PIN/, '48-29-15');
  await press('Continue');
}

describe('the setup wizard', () => {
  it('AC-1: asks five steps, shows a review, and sends everything only from there', async () => {
    const { actions, onCreated } = open();
    await fillAll();

    expect(title()).toBe('Review');
    expect(actions.create).not.toHaveBeenCalled();
    expect(screen.getByRole('region', { name: 'Tax' }).textContent).toContain('VAT 7.5%, added on top');
    expect(document.body.textContent).not.toContain('four quiet blue kites');
    expect(document.body.textContent).not.toContain('482915');

    await press('Create the shop');
    expect(actions.create).toHaveBeenCalledWith({
      code: 'the-setup-code',
      business: {
        name: 'Ada Stores',
        type: 'one',
        currencyCode: 'NGN',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        locale: 'en-NG',
      },
      branch: { name: 'Ikeja Mall', code: 'IKEJA', address: undefined, phoneNumber: undefined },
      tax: { name: 'VAT', rateBp: 750, inclusive: false },
      owner: { name: 'Ada', email: 'ada@shop.test', password: 'four quiet blue kites', pin: '482915' },
    });
    expect(onCreated).toHaveBeenCalledOnce();
  });

  it('AC-2: a wrong code is refused on the first step', async () => {
    open({ checkCode: async () => refused('setup_code_invalid') });
    type(/^Setup code/, 'a-wrong-code');
    await press('Continue');
    expect(title()).toBe('Setup code');
    expect(screen.getAllByText(/This is not the setup code/).length).toBeGreaterThan(0);
  });

  it('AC-3: a kind of business that comes later cannot be picked', async () => {
    open();
    type(/^Setup code/, 'the-setup-code');
    await press('Continue');
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /First kind/ }).checked).toBe(true);
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /Second kind/ }).disabled).toBe(true);
    expect(screen.getByText('Coming later')).toBeDefined();
  });

  it('stays on a step until its answers are right, and Back keeps them', async () => {
    open();
    type(/^Setup code/, 'the-setup-code');
    await press('Continue');
    await press('Continue');
    expect(title()).toBe('Your business');
    expect(screen.getAllByText('Enter a name').length).toBeGreaterThan(0);
    type(/^Business name/, 'Ada Stores');
    await press('Continue');
    await press('Back');
    expect(screen.getByLabelText<HTMLInputElement>(/^Business name/).value).toBe('Ada Stores');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('opens the step the server refused, with its message', async () => {
    const issues = [{ path: ['owner', 'email'], message: 'Enter an email address' }];
    open({ create: async () => ({ ...refused('unprocessable_entity'), issues }) });
    await fillAll();
    await press('Create the shop');
    expect(title()).toBe('You, the owner');
    expect(screen.getAllByText('Enter an email address').length).toBeGreaterThan(0);
  });

  it('AC-2: a shop that exists already leads to sign in, also when the first answer got lost', async () => {
    open({ create: async () => refused('setup_done') });
    await fillAll();
    await press('Create the shop');
    expect(title()).toBe('This shop is already set up');
    expect(screen.getByRole('link', { name: 'Go to sign in' }).getAttribute('href')).toBe('/sign-in');
    cleanup();

    open({ create: async () => refused('unreachable'), status: async () => ({ ...setup, done: true }) });
    await fillAll();
    await press('Create the shop');
    expect(title()).toBe('This shop is already set up');
    cleanup();

    open({ create: async () => refused('unreachable') });
    await fillAll();
    await press('Create the shop');
    expect(title()).toBe('Review');
    expect(within(screen.getByRole('main')).getByText(/Your answers are still here/)).toBeDefined();
  });
});

describe('the answers', () => {
  it('reads a rate as basis points, without floats', () => {
    expect(['7.5', '7,5 %', '20', '0.07'].map(readRate)).toEqual([750, 750, 2000, 7]);
    expect(readRate('7.555')).toBe('Use at most 2 decimals');
    expect(readRate('')).toBe('Enter a rate');
    expect(readRate('a lot')).toMatch(/Enter a number/);
  });

  it('a currency suggests its locale and tax, but never over what was typed', () => {
    const draft = emptyDraft(setup.businessTypes);
    const ghana = withCurrency(draft, 'GHS');
    expect(ghana.business.locale).toBe('en-GH');
    expect(ghana.tax.charges).toBe(false);
    expect(withCurrency(ghana, 'NGN').tax).toEqual(draft.tax);
    const typed = { ...draft, tax: { ...draft.tax, rate: '15' } };
    expect(withCurrency(typed, 'GHS').tax.rate).toBe('15');
  });

  it('finds the step of a refusal', () => {
    expect(refusedStep(refused('business_type_unavailable'))?.step).toBe('business');
    expect(refusedStep(refused('internal_error'))).toBeNull();
  });
});

describe('waiting for the server', () => {
  it('AC-4: goes on once the server is ready, and offers a restart when it takes long', async () => {
    vi.useFakeTimers();
    const answers = [null, { ...setup, done: true }, { ...setup, done: true }];
    let last: SetupStatus = { ...setup, done: true };
    const check = vi.fn<() => Promise<SetupStatus | null>>(async () =>
      answers.length > 0 ? (answers.shift() ?? null) : last,
    );
    const onReady = vi.fn<() => void>();
    const restart = vi.fn<() => Promise<ApiAnswer<null>>>(async () => ({ ok: true, data: null }));
    render(
      <StackposUiProvider density="compact" mode="light">
        <StartingPage check={check} onReady={onReady} restart={restart} />
      </StackposUiProvider>,
    );
    await act(() => vi.advanceTimersByTimeAsync(59_000));
    expect(check.mock.calls.length).toBeGreaterThan(50);
    expect(screen.queryByRole('button', { name: 'Restart' })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    fireEvent.click(screen.getByRole('button', { name: 'Restart' }));
    expect(restart).toHaveBeenCalledOnce();
    expect(onReady).not.toHaveBeenCalled();
    last = { ...last, ready: true };
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(onReady).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});
