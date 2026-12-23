import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { STATUS_ROLES, StatusChip } from './StatusChip.js';

// Spec 0005 AC-10: a color role plus a text label, never color alone. Used on both apps, so it is
// checked in compact and touch, in every mode.

const LABELS = {
  neutral: 'Draft',
  info: 'Syncing',
  success: 'Paid',
  warning: 'Waiting to sync',
  danger: 'Failed',
} as const;

function AllRoles() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      {STATUS_ROLES.map((status) => (
        <StatusChip key={status} status={status} label={LABELS[status]} />
      ))}
    </div>
  );
}

const meta = { component: AllRoles } satisfies Meta<typeof AllRoles>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Each role shows its words and an icon; the icon is decorative, the words carry the state. */
export const Light: Story = {
  play: async ({ canvas, canvasElement }) => {
    for (const status of STATUS_ROLES) {
      const chip = canvasElement.querySelector(`[data-stackpos-status="${status}"]`);
      await expect(chip).toHaveTextContent(LABELS[status]);
      await expect(chip?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
    await expect(canvas.getByText('Paid')).toBeVisible();
  },
};

export const Dark: Story = { globals: { mode: 'dark' } };

export const Contrast: Story = { globals: { mode: 'contrast' } };

export const Touch: Story = { globals: { density: 'touch' } };

export const TouchContrast: Story = { globals: { density: 'touch', mode: 'contrast' } };
