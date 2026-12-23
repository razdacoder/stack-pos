// @vitest-environment jsdom
// covers: spec 0005 AC-22 (accent with preview, logo upload and removal, locale with a sample amount, API errors
// in plain words, upload disabled with its reason when storage is unavailable).
import { DEFAULT_BRANDING, LOGO_LIMITS, type Branding } from '@stackpos/core';
import { StackposUiProvider } from '@stackpos/ui';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BrandingResult } from './branding-api';
import {
  BrandingSettingsPage,
  describeFailure,
  UPLOADS_OFF_REASON,
  type BrandingSettingsActions,
} from './BrandingSettingsPage';

const configured: Branding = { ...DEFAULT_BRANDING, name: 'Ada Stores', configured: true };

function setup(branding: Branding, result: BrandingResult = { ok: true, data: branding }) {
  const update = vi.fn<BrandingSettingsActions['update']>(async () => result);
  const uploadLogo = vi.fn<BrandingSettingsActions['uploadLogo']>(async () => result);
  const removeLogo = vi.fn<BrandingSettingsActions['removeLogo']>(async () => result);
  const refresh = vi.fn<BrandingSettingsActions['refresh']>(async () => {});
  render(
    <StackposUiProvider density="compact" mode="light" branding={branding}>
      <BrandingSettingsPage branding={branding} actions={{ update, uploadLogo, removeLogo, refresh }} />
    </StackposUiProvider>,
  );
  return { update, uploadLogo, removeLogo, refresh };
}

const withUploads: Branding = { ...configured, logoUploads: true };
const withLogo: Branding = {
  ...withUploads,
  logo: { url: 'https://logos.example.com/branding/logo/a.png', mime: 'image/png', width: 300, height: 120 },
};

function fileInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no file input');
  return input;
}

async function pick(file: File) {
  await act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
  });
}

const png = (bytes: number) => new File([new Uint8Array(bytes)], 'logo.png', { type: 'image/png' });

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

describe('BrandingSettingsPage logo', () => {
  afterEach(cleanup);

  it('disables the upload and says why when storage is unavailable', () => {
    setup(configured);
    expect(screen.getByRole('button', { name: 'Upload a logo' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getAllByText(UPLOADS_OFF_REASON).length).toBeGreaterThan(0);
    expect(screen.getByText(/No logo yet/)).toBeDefined();
  });

  it('uploads a picked file, confirms it, and refreshes the dashboard branding', async () => {
    const { uploadLogo, refresh } = setup(withUploads, { ok: true, data: withLogo });
    expect(screen.getByRole('button', { name: 'Upload a logo' }).getAttribute('aria-disabled')).not.toBe('true');
    const file = png(2_000);
    await pick(file);
    expect(uploadLogo).toHaveBeenCalledWith(file);
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByText('Logo saved')).toBeDefined();
  });

  it('refuses a file over 256 KB in the browser without sending it', async () => {
    const { uploadLogo } = setup(withUploads);
    await pick(png(LOGO_LIMITS.maxBytes + 1));
    expect(uploadLogo).not.toHaveBeenCalled();
    expect(screen.getByText(/larger than 256 KB/)).toBeDefined();
  });

  it('shows each upload refusal from the API in plain words', async () => {
    setup(withUploads, { ok: false, code: 'logo_type_unsupported', message: 'raw' });
    await pick(png(2_000));
    expect(screen.getByText(/must be a PNG or WebP image/)).toBeDefined();
  });

  it('shows the current logo and removes it', async () => {
    const { removeLogo, refresh } = setup(withLogo, { ok: true, data: withUploads });
    expect(screen.getByRole('img', { name: 'Ada Stores' }).getAttribute('src')).toBe(withLogo.logo?.url);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Remove logo' })));
    expect(removeLogo).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByText('Logo removed')).toBeDefined();
  });
});

describe('describeFailure', () => {
  it('has plain words for every branding refusal', () => {
    for (const code of [
      'validation_failed',
      'business_not_configured',
      'unreachable',
      'logo_too_large',
      'logo_type_unsupported',
      'logo_dimensions_invalid',
      'branding_storage_unavailable',
    ]) {
      expect(describeFailure({ ok: false, code, message: 'raw' })).not.toBe('raw');
    }
  });
});
