import { DEFAULT_BRANDING } from '@stackpos/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import { Button, HStack } from '../index.js';
import { ThemePreview } from './ThemePreview.js';

const meta = {
  component: ThemePreview,
  args: {
    mode: 'light',
    accent: '#e11d48',
    label: 'Light preview',
    children: <Button label="Charge" variant="primary" />,
  },
} satisfies Meta<typeof ThemePreview>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The tile shows its own accent while the page around it keeps the default. */
export const ScopedAccent: Story = {
  render: (args) => (
    <HStack gap={4}>
      <Button label="Page" variant="primary" />
      <ThemePreview {...args} />
    </HStack>
  ),
  play: async ({ canvas }) => {
    await waitFor(() =>
      expect(getComputedStyle(canvas.getByRole('button', { name: 'Charge' })).backgroundColor).toBe('rgb(225, 29, 72)'),
    );
    await expect(getComputedStyle(canvas.getByRole('button', { name: 'Page' })).backgroundColor).toBe(
      'rgb(15, 118, 110)',
    );
  },
};

export const DarkTile: Story = { args: { mode: 'dark', label: 'Dark preview' } };

export const ContrastTileIgnoresAccent: Story = {
  args: { mode: 'contrast', label: 'High contrast preview' },
  parameters: { branding: { ...DEFAULT_BRANDING, accent: '#e11d48', configured: true } },
  play: async ({ canvas }) => {
    // Neither the tile's accent nor the page's business accent reaches high contrast.
    await expect(getComputedStyle(canvas.getByRole('button', { name: 'Charge' })).backgroundColor).not.toBe(
      'rgb(225, 29, 72)',
    );
  },
};

export const HalfTypedSeed: Story = { args: { accent: '#e11' } };
