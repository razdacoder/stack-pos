// @vitest-environment jsdom
// covers: spec 0005 AC-21 in the rendered till: branding_state results apply at once (accent, locale,
// logo), BrandMark shows the name with no logo, the defaults hold while the command has nothing, and the
// color mode is this till's own choice in webview storage.
import { currencyCodeSchema, type BrandingState } from '@stackpos/core';
import { BrandMark, MoneyText } from '@stackpos/ui';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TILL_THEME_KEY } from './till-branding.js';
import { TillBrandingProvider, useTillColorMode, type TillBrandingSource } from './TillBrandingProvider.js';

vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn<() => Promise<() => void>>() }));
vi.mock('../lib/commands.js', () => ({ callCommand: vi.fn<() => Promise<unknown>>() }));

const ada = (accent: string, logo = false): BrandingState => ({
  branding: {
    name: 'Ada Stores',
    locale: 'fr-FR',
    currency: { code: currencyCodeSchema.parse('NGN'), minorUnitDigits: 2 },
    accent,
    ...(logo ? { logo: { mime: 'image/png', width: 300, height: 120, dataBase64: btoa('\x89PNG') } } : {}),
  },
});

/** A source whose answers the test controls, and whose change event the test fires. */
function fakeSource(initial: BrandingState) {
  let current = initial;
  let onChange: (() => void) | undefined;
  const source: TillBrandingSource = {
    load: vi.fn<() => Promise<BrandingState>>(() => Promise.resolve(current)),
    subscribe: (handler) => {
      onChange = handler;
      return () => {
        onChange = undefined;
      };
    },
  };
  return {
    source,
    async change(next: BrandingState) {
      current = next;
      await act(async () => {
        onChange?.();
        await Promise.resolve();
      });
    },
    get listening() {
      return onChange !== undefined;
    },
  };
}

const brandCss = () => document.querySelector('style[data-stackpos-brand]')?.textContent ?? '';

function ModeProbe() {
  const { mode, setMode } = useTillColorMode();
  return (
    <button type="button" onClick={() => setMode('dark')}>
      {`mode ${mode}`}
    </button>
  );
}

async function renderTill(source: TillBrandingSource) {
  await act(async () => {
    render(
      <TillBrandingProvider source={source}>
        <BrandMark />
        <MoneyText amount={1_250_000} />
        <ModeProbe />
      </TillBrandingProvider>,
    );
  });
}

describe('TillBrandingProvider', () => {
  let urls = 0;
  const revoked: string[] = [];

  beforeEach(() => {
    urls = 0;
    revoked.length = 0;
    localStorage.clear();
    // jsdom has no object URLs; the till webview does.
    URL.createObjectURL = vi.fn<(blob: Blob) => string>(() => `blob:logo-${++urls}`);
    URL.revokeObjectURL = vi.fn<(url: string) => void>((url) => {
      revoked.push(url);
    });
  });
  afterEach(cleanup);

  it('keeps the defaults while the till store has no branding', async () => {
    await renderTill(fakeSource({}).source);
    expect(screen.getByText('Stackpos')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(brandCss()).toContain('light-dark(#0f766e');
    expect(screen.getByText(/12,500\.00/)).toBeTruthy();
  });

  it('applies a stored accent and locale, showing the name in type with no logo', async () => {
    await renderTill(fakeSource(ada('#e11d48')).source);
    expect(screen.getByText('Ada Stores')).toBeTruthy();
    expect(brandCss()).toContain('light-dark(#e11d48');
    expect(screen.getByText(/12\s500,00/)).toBeTruthy();
  });

  it('applies a new accent the moment branding_changed fires, with no safe point wait', async () => {
    const fake = fakeSource(ada('#e11d48'));
    await renderTill(fake.source);
    await fake.change(ada('#1d4ed8'));
    expect(brandCss()).toContain('light-dark(#1d4ed8');
  });

  it('shows the cached logo from a blob URL and revokes the old one when it is replaced', async () => {
    const fake = fakeSource(ada('#e11d48', true));
    await renderTill(fake.source);
    expect(screen.getByRole('img', { name: 'Ada Stores' }).getAttribute('src')).toBe('blob:logo-1');
    await fake.change(ada('#e11d48', true));
    expect(screen.getByRole('img', { name: 'Ada Stores' }).getAttribute('src')).toBe('blob:logo-2');
    expect(revoked).toEqual(['blob:logo-1']);
    await fake.change(ada('#e11d48'));
    expect(screen.queryByRole('img')).toBeNull();
    expect(revoked).toEqual(['blob:logo-1', 'blob:logo-2']);
  });

  it('drops an answer older than the last one applied', async () => {
    const answers: ((state: BrandingState) => void)[] = [];
    let onChange: (() => void) | undefined;
    const source: TillBrandingSource = {
      load: () => new Promise((resolve) => answers.push(resolve)),
      subscribe: (handler) => {
        onChange = handler;
        return () => undefined;
      },
    };
    await renderTill(source);
    act(() => onChange?.());
    await act(async () => answers[1]?.(ada('#1d4ed8')));
    await act(async () => answers[0]?.(ada('#e11d48')));
    expect(brandCss()).toContain('light-dark(#1d4ed8');
  });

  it('stops listening and frees the logo URL on unmount', async () => {
    const fake = fakeSource(ada('#e11d48', true));
    await renderTill(fake.source);
    cleanup();
    expect(fake.listening).toBe(false);
    expect(revoked).toEqual(['blob:logo-1']);
  });

  it('starts in light, keeps a saved mode, and saves a new choice in webview storage', async () => {
    await renderTill(fakeSource({}).source);
    expect(screen.getByRole('button').textContent).toBe('mode light');
    act(() => screen.getByRole('button').click());
    expect(screen.getByRole('button').textContent).toBe('mode dark');
    expect(localStorage.getItem(TILL_THEME_KEY)).toBe('dark');
    cleanup();
    await renderTill(fakeSource({}).source);
    expect(screen.getByRole('button').textContent).toBe('mode dark');
  });
});
