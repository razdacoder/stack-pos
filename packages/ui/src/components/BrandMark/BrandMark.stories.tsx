import { DEFAULT_BRANDING, type Branding } from '@stackpos/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { BrandMark } from './BrandMark.js';

/** A 240 by 80 PNG drawn in the browser, so the story needs no binary file in the repo. */
function sampleLogo(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 240;
  canvas.height = 80;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#0f766e';
    context.fillRect(0, 0, 80, 80);
    context.fillStyle = '#111315';
    context.font = 'bold 36px sans-serif';
    context.fillText('Ada', 96, 54);
  }
  return canvas.toDataURL('image/png');
}

const business: Branding = { ...DEFAULT_BRANDING, name: 'Ada Stores', configured: true };

const meta = {
  component: BrandMark,
  parameters: { branding: business },
} satisfies Meta<typeof BrandMark>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No logo: the business name in type. */
export const NameOnly: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Ada Stores')).toBeVisible();
    await expect(canvas.queryByRole('img')).toBeNull();
  },
};

export const Logo: Story = {
  parameters: {
    branding: { ...business, logo: { url: sampleLogo(), mime: 'image/png', width: 240, height: 80 } },
  },
  play: async ({ canvas }) => {
    const image = canvas.getByRole('img', { name: 'Ada Stores' });
    await waitFor(() => expect(image).toHaveProperty('complete', true));
    await expect(image.getBoundingClientRect().height).toBe(32);
  },
};

/** A logo URL that fails to load falls back to the name, so the header is never blank. */
export const BrokenLogoFallsBackToName: Story = {
  parameters: {
    branding: { ...business, logo: { url: '/missing-logo.png', mime: 'image/png', width: 240, height: 80 } },
  },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getByText('Ada Stores')).toBeVisible());
    await expect(canvas.queryByRole('img')).toBeNull();
  },
};

export const Large: Story = { args: { size: 'large' } };

export const Dark: Story = { globals: { mode: 'dark' } };
