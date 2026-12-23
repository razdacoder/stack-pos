import type { Money } from '@stackpos/core';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, waitFor } from 'storybook/test';
import { MoneyText } from '../MoneyText/MoneyText.js';
import { MoneyInput, type MoneyInputProps } from './MoneyInput.js';

// Spec 0005 AC-6: integer minor units only, extra decimals refused, the locale's separator or `.`.

/** Holds the value like a real form does, and shows it back through MoneyText. */
function Controlled(props: Omit<MoneyInputProps, 'value'> & { initial?: Money | null }) {
  const { initial = null, onChange, ...rest } = props;
  const [value, setValue] = useState<Money | null>(initial);
  return (
    <div style={{ display: 'grid', gap: 8, maxWidth: 320 }}>
      <MoneyInput
        {...rest}
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
      <p data-testid="emitted">{value === null ? 'empty' : String(value)}</p>
      {value === null ? null : <MoneyText amount={value} {...(rest.locale ? { locale: rest.locale } : {})} />}
    </div>
  );
}

const meta = {
  component: Controlled,
  args: { label: 'Amount tendered', onChange: fn() },
} satisfies Meta<typeof Controlled>;

export default meta;
type Story = StoryObj<typeof meta>;

const input = (canvas: { getByRole: (role: 'textbox', options: { name: string }) => HTMLElement }) =>
  canvas.getByRole('textbox', { name: 'Amount tendered' });

/** Typing emits whole minor units; a third decimal place is refused and the field says why. */
export const Typing: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(input(canvas), '12.5');
    await expect(args.onChange).toHaveBeenLastCalledWith(1250);
    await userEvent.type(input(canvas), '05');
    await expect(input(canvas)).toHaveValue('12.50');
    await expect(canvas.getByTestId('emitted')).toHaveTextContent('1250');
    await waitFor(() => expect(canvas.getByText('Up to 2 decimal places.')).toBeVisible());
    for (const [value] of args.onChange.mock.calls) {
      await expect(value === null || Number.isSafeInteger(value)).toBe(true);
    }
    await userEvent.clear(input(canvas));
    await expect(args.onChange).toHaveBeenLastCalledWith(null);
  },
};

/** A paste is read the same way: digits and one decimal point, nothing else. */
export const Paste: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.click(input(canvas));
    await userEvent.paste('12,500.00');
    await expect(input(canvas)).toHaveValue('');
    await expect(args.onChange).not.toHaveBeenCalled();
    await userEvent.paste('12500.75');
    await expect(args.onChange).toHaveBeenLastCalledWith(1_250_075);
  },
};

/** French writes a comma; the dot is accepted too. */
export const FrenchLocale: Story = {
  args: { locale: 'fr-FR', currencyCode: 'EUR', initial: 1250 as Money },
  play: async ({ args, canvas, userEvent }) => {
    await expect(input(canvas)).toHaveValue('12,50');
    await userEvent.clear(input(canvas));
    await userEvent.type(input(canvas), '3,4');
    await expect(args.onChange).toHaveBeenLastCalledWith(340);
  },
};

/** A currency with no minor units refuses any decimal point. */
export const ZeroDigitCurrency: Story = {
  args: { currencyCode: 'JPY', minorUnitDigits: 0, locale: 'ja-JP' },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(input(canvas), '1500.');
    await expect(input(canvas)).toHaveValue('1500');
    await expect(args.onChange).toHaveBeenLastCalledWith(1500);
    await waitFor(() => expect(canvas.getByText('This currency has no decimal places.')).toBeVisible());
  },
};

export const NegativeAllowed: Story = {
  args: { allowNegative: true, label: 'Adjustment' },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: 'Adjustment' }), '-2.5');
    await expect(args.onChange).toHaveBeenLastCalledWith(-250);
  },
};

export const NegativeRefused: Story = {
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.type(input(canvas), '-');
    await expect(input(canvas)).toHaveValue('');
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const WithError: Story = { args: { error: 'Enter the amount tendered.' } };

export const Disabled: Story = { args: { isDisabled: true, initial: 50000 as Money } };

export const Dark: Story = { args: { initial: 1_250_000 as Money }, globals: { mode: 'dark' } };

export const Contrast: Story = { args: { initial: 1_250_000 as Money }, globals: { mode: 'contrast' } };

/** On the till: 48px or taller, tabular numerals. */
export const Touch: Story = {
  args: { initial: 1_250_000 as Money },
  globals: { density: 'touch' },
  play: async ({ canvas }) => {
    const field = input(canvas);
    await expect(getComputedStyle(field).fontVariantNumeric).toContain('tabular-nums');
    const box = field.closest('[data-pressable-container]') ?? field;
    await expect(box.getBoundingClientRect().height).toBeGreaterThanOrEqual(48);
  },
};
