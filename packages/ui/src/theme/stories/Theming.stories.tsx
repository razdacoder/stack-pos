import { Dialog } from '@astryxdesign/core/Dialog';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { expect, waitFor, within } from 'storybook/test';
import { Button, Text } from '../../index.js';

// Slice 1 exit check (a), spec 0005: a variable set in the `stackpos-brand` layer beats the Astryx theme
// value, on the theme element, inside a Dialog (Astryx renders a native <dialog> in the top layer) and in
// a portal on document.body (where toasts and tooltips go), which only the <html> theme attribute reaches.
const BRAND_RED = '#e11d48';
const BRAND_RED_RGB = 'rgb(225, 29, 72)';
const BRAND_CSS = `@layer stackpos-brand { [data-astryx-theme] { --color-accent: ${BRAND_RED}; --color-on-accent: #ffffff; } }`;

function BrandOverride({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = BRAND_CSS;
    document.head.append(style);
    return () => style.remove();
  }, []);
  return children;
}

function BrandedDialog() {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <BrandOverride>
      <Button label="Page action" variant="primary" />
      <Dialog isOpen={isOpen} onOpenChange={setIsOpen}>
        <Text as="p">Overlay content</Text>
        <Button label="Overlay action" variant="primary" />
      </Dialog>
      {createPortal(<Button label="Portal action" variant="primary" />, document.body)}
    </BrandOverride>
  );
}

const meta = {
  component: BrandedDialog,
  globals: { mode: 'light' },
} satisfies Meta<typeof BrandedDialog>;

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
