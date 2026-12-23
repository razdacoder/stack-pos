import type { Meta, StoryObj } from '@storybook/react-vite';
import { DEFAULT_BRANDING } from '@stackpos/core';
import { expect, fn } from 'storybook/test';
import { Button } from '../index.js';

const meta = {
  component: Button,
  args: { label: 'Charge', variant: 'primary', onClick: fn() },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Light: Story = {
  globals: { mode: 'light' },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Charge' }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};

export const Dark: Story = { globals: { mode: 'dark' } };

export const Contrast: Story = { globals: { mode: 'contrast' } };

export const Secondary: Story = { args: { label: 'Hold sale', variant: 'secondary' } };

export const Disabled: Story = {
  args: { isDisabled: true },
  play: async ({ canvas }) => {
    // Astryx keeps a disabled button focusable and marks it with aria-disabled.
    await expect(canvas.getByRole('button', { name: 'Charge' })).toHaveAttribute('aria-disabled', 'true');
  },
};

/** Proves the shared stylesheet and the stackpos theme loaded: the primary fill is the deep teal accent. */
export const CssCheck: Story = {
  globals: { mode: 'light' },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Charge' });
    await expect(getComputedStyle(button).backgroundColor).toBe('rgb(15, 118, 110)');
  },
};

/** A business accent from the branding reaches the button through the provider's brand layer. */
export const BusinessAccent: Story = {
  globals: { mode: 'light' },
  parameters: { branding: { ...DEFAULT_BRANDING, accent: '#e11d48', configured: true } },
  play: async ({ canvas }) => {
    const button = canvas.getByRole('button', { name: 'Charge' });
    await expect(getComputedStyle(button).backgroundColor).toBe('rgb(225, 29, 72)');
  },
};
