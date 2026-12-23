import { Dialog } from '@astryxdesign/core/Dialog';
import { DEFAULT_BRANDING } from '@stackpos/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { expect, waitFor, within } from 'storybook/test';
import { Button, Text } from '../../index.js';

// Slice 1 exit check (a), spec 0005: the business accent, written by the provider in the
// `stackpos-brand` layer, beats the Astryx theme value on the theme element, inside a Dialog (Astryx
// renders a native <dialog> in the top layer) and in a portal on document.body (where toasts and
// tooltips go), which only the <html> theme attribute reaches.
const BRAND_RED_RGB = 'rgb(225, 29, 72)';
/** The high contrast accent from contrast.css (`#5eead4`). */
const CONTRAST_ACCENT_RGB = 'rgb(94, 234, 212)';

function BrandedOverlays() {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      <Button label="Page action" variant="primary" />
      <Dialog isOpen={isOpen} onOpenChange={setIsOpen}>
        <Text as="p">Overlay content</Text>
        <Button label="Overlay action" variant="primary" />
      </Dialog>
      {createPortal(<Button label="Portal action" variant="primary" />, document.body)}
    </>
  );
}

const meta = {
  component: BrandedOverlays,
  globals: { mode: 'light' },
  parameters: { branding: { ...DEFAULT_BRANDING, accent: '#e11d48', configured: true } },
} satisfies Meta<typeof BrandedOverlays>;

export default meta;
type Story = StoryObj<typeof meta>;

export const BrandLayerWins: Story = {
  play: async ({ canvas, canvasElement }) => {
    const pageButton = canvas.getByRole('button', { name: 'Page action' });
    await waitFor(() => expect(getComputedStyle(pageButton).backgroundColor).toBe(BRAND_RED_RGB));

    const body = within(canvasElement.ownerDocument.body);
    const overlayButton = await body.findByRole('button', { name: 'Overlay action' });
    await expect(overlayButton.closest('dialog')?.matches(':modal')).toBe(true);
    await waitFor(() => expect(getComputedStyle(overlayButton).backgroundColor).toBe(BRAND_RED_RGB));

    const portalButton = body.getByRole('button', { name: 'Portal action', hidden: true });
    await expect(canvasElement.contains(portalButton)).toBe(false);
    await waitFor(() => expect(getComputedStyle(portalButton).backgroundColor).toBe(BRAND_RED_RGB));
  },
};

/**
 * The contrast overlay beats the business accent on the page, in the Dialog and in a body portal, through
 * the provider's marker and the copy on `<html>` (spec 0005, AC-19 and the portal check).
 */
export const ContrastBeatsBrand: Story = {
  globals: { mode: 'contrast' },
  play: async ({ canvas, canvasElement }) => {
    const document = canvasElement.ownerDocument;
    await expect(document.documentElement).toHaveAttribute('data-contrast', 'high');
    const pageButton = canvas.getByRole('button', { name: 'Page action' });
    await waitFor(() => expect(getComputedStyle(pageButton).backgroundColor).toBe(CONTRAST_ACCENT_RGB));

    const body = within(document.body);
    const overlayButton = await body.findByRole('button', { name: 'Overlay action' });
    await waitFor(() => expect(getComputedStyle(overlayButton).backgroundColor).toBe(CONTRAST_ACCENT_RGB));

    const portalButton = body.getByRole('button', { name: 'Portal action', hidden: true });
    await expect(canvasElement.contains(portalButton)).toBe(false);
    await waitFor(() => expect(getComputedStyle(portalButton).backgroundColor).toBe(CONTRAST_ACCENT_RGB));
  },
};
