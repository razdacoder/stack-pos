// @vitest-environment jsdom
// covers: spec 0005 AC-22 (accent with preview, locale with a sample amount, API errors in plain words).
import { DEFAULT_BRANDING, type Branding } from '@stackpos/core';
import { StackposUiProvider } from '@stackpos/ui';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BrandingResult } from './branding-api';
import { BrandingSettingsPage, describeFailure, type BrandingSettingsActions } from './BrandingSettingsPage';

const configured: Branding = { ...DEFAULT_BRANDING, name: 'Ada Stores', configured: true };

function setup(branding: Branding, result: BrandingResult = { ok: true, data: branding }) {
  const update = vi.fn<BrandingSettingsActions['update']>(async () => result);
  const refresh = vi.fn<BrandingSettingsActions['refresh']>(async () => {});
  render(
    <StackposUiProvider density="compact" mode="light" branding={branding}>
      <BrandingSettingsPage branding={branding} actions={{ update, refresh }} />
    </StackposUiProvider>,
  );
  return { update, refresh };
}

const accentInput = () => screen.getByRole('textbox', { name: /Accent/ });
const saveButton = () => screen.getByRole('button', { name: 'Save' });

describe('BrandingSettingsPage', () => {
  afterEach(cleanup);

  it('shows three labelled preview tiles and a sample amount in the current locale', () => {
    setup(configured);
    for (const name of ['Light preview', 'Dark preview', 'High contrast preview']) {
      expect(screen.getByRole('region', { name })).toBeDefined();
    }
    expect(screen.getAllByText('₦12,500.00').length).toBeGreaterThan(0);
  });

  it('sends only the changed field, then refreshes the dashboard branding', async () => {
    const { update, refresh } = setup(configured, { ok: true, data: { ...configured, accent: '#e11d48' } });
    fireEvent.change(accentInput(), { target: { value: '#E11D48' } });
    await act(async () => fireEvent.click(saveButton()));
    expect(update).toHaveBeenCalledWith({ accent: '#e11d48' });
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByText('Saved')).toBeDefined();
  });

  it('flags a malformed hex and keeps Save disabled', () => {
    setup(configured);
    fireEvent.change(accentInput(), { target: { value: '#12' } });
    expect(screen.getAllByText(/Use #rrggbb/).length).toBeGreaterThan(0);
    expect(saveButton().getAttribute('aria-disabled')).toBe('true');
  });

  it('explains an unusable color in plain words and offers the suggestion', async () => {
    setup(configured, {
      ok: false,
      code: 'branding_accent_unusable',
      message: 'raw',
      suggestion: '#cacaca',
    });
    fireEvent.change(accentInput(), { target: { value: '#ffffff' } });
    await act(async () => fireEvent.click(saveButton()));
    expect(screen.getByText(/cannot be made readable/)).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Use #cacaca' }));
    expect((accentInput() as HTMLInputElement).value).toBe('#cacaca');
  });

  it('keeps Save disabled before the business exists', () => {
    setup(DEFAULT_BRANDING);
    expect(screen.getByText('Set up the business first')).toBeDefined();
    fireEvent.change(accentInput(), { target: { value: '#e11d48' } });
    expect(saveButton().getAttribute('aria-disabled')).toBe('true');
  });
});

describe('describeFailure', () => {
  it('has plain words for every branding refusal', () => {
    for (const code of ['validation_failed', 'business_not_configured', 'unreachable']) {
      expect(describeFailure({ ok: false, code, message: 'raw' })).not.toBe('raw');
    }
  });
});
