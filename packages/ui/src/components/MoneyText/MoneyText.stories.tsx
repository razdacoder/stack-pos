import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import { MoneyText } from './MoneyText.js';

const meta = {
  component: MoneyText,
  args: { amount: 1_250_000 },
} satisfies Meta<typeof MoneyText>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Default branding: naira, 2 digits, en-NG. */
export const Naira: Story = {
  play: async ({ canvas }) => {
    const text = canvas.getByText(/12,500\.00/);
    await expect(text).toBeVisible();
    await expect(getComputedStyle(text).fontVariantNumeric).toContain('tabular-nums');
  },
};

export const FrenchLocale: Story = {
  args: { locale: 'fr-FR' },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/12\s500,00/)).toBeVisible();
  },
};

export const ZeroDigitCurrency: Story = {
  args: { amount: 1500, currencyCode: 'JPY', minorUnitDigits: 0, locale: 'ja-JP' },
};

export const Negative: Story = { args: { amount: -505 } };

export const Dark: Story = { globals: { mode: 'dark' } };
