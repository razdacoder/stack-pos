import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect } from 'storybook/test';
import { FileInput } from '../index.js';

const OFF_REASON = 'Logo storage is not set up on this deployment';

function LogoPicker({ isDisabled = false }: { isDisabled?: boolean }) {
  const [file, setFile] = useState<File | File[] | null>(null);
  return (
    <FileInput
      label="Logo"
      // Disabled shows its reason in the description too, not only in a hover tooltip.
      description={isDisabled ? OFF_REASON : 'PNG or WebP, up to 256 KB'}
      accept="image/png,image/webp"
      value={file}
      onChange={setFile}
      isDisabled={isDisabled}
      {...(isDisabled ? { disabledMessage: OFF_REASON } : {})}
    />
  );
}

const meta = { component: LogoPicker } satisfies Meta<typeof LogoPicker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Logo')).toBeVisible();
  },
};

/**
 * Disabled always says why (spec 0005, AC-22). The dimmed label and placeholder are an inactive control,
 * which WCAG 1.4.3 exempts from contrast; axe cannot see that (the disabled state is `aria-disabled` on a
 * separate button), so only those two parts skip the contrast rule. The reason itself is still checked.
 */
export const DisabledWithReason: Story = {
  args: { isDisabled: true },
  parameters: {
    a11y: {
      config: {
        rules: [{ id: 'color-contrast', selector: '*:not(label *):not([data-pressable-container] *)' }],
      },
    },
  },
  play: async ({ canvas }) => {
    const reasons = canvas.getAllByText(OFF_REASON);
    await expect(reasons.some((node) => node.checkVisibility())).toBe(true);
    await expect(canvas.getByRole('button', { name: 'Logo' })).toHaveAttribute('aria-disabled', 'true');
  },
};

export const Dark: Story = { globals: { mode: 'dark' } };
