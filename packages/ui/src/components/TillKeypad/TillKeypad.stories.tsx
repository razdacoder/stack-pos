import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn } from 'storybook/test';
import { TillKeypad, type TillKeypadProps } from './TillKeypad.js';

// Spec 0005 AC-7: touch, the top row and the numeric keypad. The till is `touch`.

/** The keypad with the entry shown above it, as a till screen pairs them. */
function WithDisplay(props: Omit<TillKeypadProps, 'value'> & { initial?: string }) {
  const { initial = '', onChange, ...rest } = props;
  const [value, setValue] = useState(initial);
  return (
    <div style={{ display: 'grid', gap: 12, maxWidth: 320 }}>
      <output data-testid="entry" aria-label="Entry" style={{ fontVariantNumeric: 'tabular-nums', fontSize: 24 }}>
        {value === '' ? '0' : value}
      </output>
      <TillKeypad
        {...rest}
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
    </div>
  );
}

const meta = {
  component: WithDisplay,
  args: { onChange: fn() },
  globals: { density: 'touch' },
} satisfies Meta<typeof WithDisplay>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A quantity: digits only, no decimal key, and the decimal point key on the keyboard is ignored. */
export const Quantity: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '1' }));
    await userEvent.click(canvas.getByRole('button', { name: '2' }));
    await userEvent.keyboard('.3');
    await expect(canvas.getByTestId('entry')).toHaveTextContent('123');
    await expect(canvas.queryByRole('button', { name: '.' })).toBeNull();
  },
};

/** An amount in a comma locale: the decimal key writes a comma, once; `.` on the keyboard does the same. */
export const AmountFrench: Story = {
  args: { allowDecimal: true, locale: 'fr-FR' },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: ',' }));
    await userEvent.keyboard('5.0');
    await expect(canvas.getByTestId('entry')).toHaveTextContent('0,50');
  },
};

/** Cash: a `00` key, Backspace deletes one character and Delete clears. */
export const Cash: Story = {
  args: { hasDoubleZero: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: '5' }));
    await userEvent.click(canvas.getByRole('button', { name: '00' }));
    await userEvent.keyboard('[Numpad0]');
    await expect(canvas.getByTestId('entry')).toHaveTextContent('5000');
    await userEvent.keyboard('{Backspace}');
    await expect(canvas.getByTestId('entry')).toHaveTextContent('500');
    await userEvent.click(canvas.getByRole('button', { name: 'Delete last digit' }));
    await expect(canvas.getByTestId('entry')).toHaveTextContent('50');
    await userEvent.keyboard('{Delete}');
    await expect(canvas.getByTestId('entry')).toHaveTextContent('0');
  },
};

/** With a confirm action: the Enter key on screen and Enter on the keyboard both confirm. */
export const WithConfirm: Story = {
  args: { onConfirm: fn() },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.keyboard('3{Enter}');
    await expect(args.onConfirm).toHaveBeenCalledOnce();
    await userEvent.click(canvas.getByRole('button', { name: 'Enter' }));
    await expect(args.onConfirm).toHaveBeenCalledTimes(2);
  },
};

/** Tab walks the keys in reading order; Enter on a focused key presses that key, not confirm. */
export const KeyboardFocus: Story = {
  args: { onConfirm: fn() },
  play: async ({ args, canvas, userEvent }) => {
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: '1' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(canvas.getByTestId('entry')).toHaveTextContent('1');
    await expect(args.onConfirm).not.toHaveBeenCalled();
  },
};

export const MaxLength: Story = {
  args: { maxLength: 3 },
  play: async ({ canvas, userEvent }) => {
    await userEvent.keyboard('12345');
    await expect(canvas.getByTestId('entry')).toHaveTextContent('123');
  },
};

export const Disabled: Story = {
  args: { isDisabled: true },
  play: async ({ args, userEvent }) => {
    await userEvent.keyboard('12');
    await expect(args.onChange).not.toHaveBeenCalled();
  },
};

export const Dark: Story = { args: { onConfirm: fn(), allowDecimal: true }, globals: { mode: 'dark' } };

export const Contrast: Story = { args: { onConfirm: fn(), allowDecimal: true }, globals: { mode: 'contrast' } };

/** Every key is at least 48 by 48px on the till. */
export const TouchTargets: Story = {
  args: { onConfirm: fn(), allowDecimal: true },
  play: async ({ canvas }) => {
    for (const key of canvas.getAllByRole('button')) {
      const box = key.getBoundingClientRect();
      await expect(box.width >= 48 && box.height >= 48).toBe(true);
    }
  },
};
