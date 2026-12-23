import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { OfflineBanner } from './OfflineBanner.js';

// Spec 0005 AC-10 and spec 0001's 426 rule. A till component, so every story renders in `touch`.

const meta = {
  component: OfflineBanner,
  args: { state: 'offline', pending: 3 },
  globals: { density: 'touch' },
} satisfies Meta<typeof OfflineBanner>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Offline: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Offline, 3 sales waiting to sync');
  },
};

export const OneSale: Story = {
  args: { state: 'offline', pending: 1 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Offline, 1 sale waiting to sync');
  },
};

export const NothingWaiting: Story = {
  args: { state: 'offline', pending: 0 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Offline, 0 sales waiting to sync');
  },
};

/** Counts are written in the business locale. */
export const LargeCount: Story = {
  args: { state: 'offline', pending: 1204 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Offline, 1,204 sales waiting to sync');
  },
};

export const UpdateRequired: Story = {
  args: { state: 'update_required' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Update required, still selling offline');
  },
};

/** Every line can be replaced, for translation. */
export const Translated: Story = {
  args: {
    state: 'offline',
    pending: 2,
    messages: { offline: (pending) => `Hors ligne, ${pending} ventes en attente` },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('status')).toHaveTextContent('Hors ligne, 2 ventes en attente');
  },
};

export const OfflineDark: Story = { globals: { mode: 'dark' } };

export const OfflineContrast: Story = { globals: { mode: 'contrast' } };

export const UpdateRequiredDark: Story = { args: { state: 'update_required' }, globals: { mode: 'dark' } };

export const UpdateRequiredContrast: Story = { args: { state: 'update_required' }, globals: { mode: 'contrast' } };
