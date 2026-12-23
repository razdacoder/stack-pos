import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, waitFor } from 'storybook/test';
import { PinPad } from './PinPad.js';

// Spec 0005 AC-7: touch, the top row and the numeric keypad; masked digits; screen readers hear the
// count, never the digits. The till is `touch`, so every story renders there.

const meta = {
  component: PinPad,
  args: { onComplete: fn() },
  globals: { density: 'touch' },
} satisfies Meta<typeof PinPad>;

export default meta;
type Story = StoryObj<typeof meta>;

const progress = (root: HTMLElement) => root.querySelector('output');
const filled = (root: HTMLElement) => root.querySelectorAll('[data-filled="true"]').length;

/** Pressing keys fills dots and announces the count; the fourth digit completes the PIN and clears the pad. */
export const ByTouch: Story = {
  play: async ({ args, canvas, canvasElement, userEvent }) => {
    await expect(canvas.getByRole('group', { name: 'PIN' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: '4' }));
    await userEvent.click(canvas.getByRole('button', { name: '2' }));
    await expect(progress(canvasElement)).toHaveTextContent('2 of 4 digits entered');
    await expect(filled(canvasElement)).toBe(2);
    // Masked: the digits entered appear nowhere outside their own keys.
    const outsideKeys = [...canvasElement.querySelectorAll('[data-stackpos-pin-pad] > :not([data-stackpos-keypad])')]
      .map((element) => element.textContent)
      .join('');
    await expect(outsideKeys).toBe('PIN2 of 4 digits entered');
    await userEvent.click(canvas.getByRole('button', { name: '0' }));
    await userEvent.click(canvas.getByRole('button', { name: '7' }));
    await expect(args.onComplete).toHaveBeenCalledExactlyOnceWith('4207');
    await expect(progress(canvasElement)).toHaveTextContent('0 of 4 digits entered');
  },
};

/** The top row digits and the numeric keypad both type; Backspace deletes one, Delete clears. */
export const PhysicalKeyboard: Story = {
  play: async ({ args, canvasElement, userEvent }) => {
    await userEvent.keyboard('19');
    await expect(progress(canvasElement)).toHaveTextContent('2 of 4 digits entered');
    await userEvent.keyboard('{Backspace}');
    await expect(progress(canvasElement)).toHaveTextContent('1 of 4 digits entered');
    await userEvent.keyboard('{Delete}');
    await expect(progress(canvasElement)).toHaveTextContent('0 of 4 digits entered');
    await userEvent.keyboard('[Numpad5][Numpad6]78');
    await expect(args.onComplete).toHaveBeenCalledExactlyOnceWith('5678');
  },
};

/** Tab reaches every key in reading order, and Enter or Space presses the focused one. */
export const KeyboardFocus: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: '1' })).toHaveFocus();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: '2' })).toHaveFocus();
    await userEvent.keyboard(' ');
    await expect(progress(canvasElement)).toHaveTextContent('1 of 4 digits entered');
    await userEvent.click(canvas.getByRole('button', { name: 'Delete last digit' }));
    await expect(progress(canvasElement)).toHaveTextContent('0 of 4 digits entered');
  },
};

export const SixDigits: Story = {
  args: { length: 6 },
  play: async ({ args, canvasElement, userEvent }) => {
    await expect(canvasElement.querySelectorAll('[data-filled]').length).toBe(6);
    await userEvent.keyboard('12345');
    await expect(args.onComplete).not.toHaveBeenCalled();
    await userEvent.keyboard('6');
    await expect(args.onComplete).toHaveBeenCalledWith('123456');
  },
};

/** Keys typed into a text field elsewhere stay in that field. */
export const LeavesTextFieldsAlone: Story = {
  render: (args) => (
    <div style={{ display: 'grid', gap: 16 }}>
      <label>
        Note <input aria-label="Note" />
      </label>
      <PinPad {...args} />
    </div>
  ),
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.type(canvas.getByRole('textbox', { name: 'Note' }), '12');
    await expect(canvas.getByRole('textbox', { name: 'Note' })).toHaveValue('12');
    await expect(progress(canvasElement)).toHaveTextContent('0 of 4 digits entered');
  },
};

export const WrongPin: Story = {
  args: { error: 'Wrong PIN, try again.' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('group', { name: 'PIN' })).toHaveAccessibleDescription('Wrong PIN, try again.');
  },
};

export const Disabled: Story = {
  args: { isDisabled: true },
  play: async ({ args, userEvent }) => {
    await userEvent.keyboard('1234');
    await expect(args.onComplete).not.toHaveBeenCalled();
  },
};

export const Dark: Story = { globals: { mode: 'dark' } };

export const Contrast: Story = { globals: { mode: 'contrast' } };

/** Every key is at least 48 by 48px on the till. */
export const TouchTargets: Story = {
  play: async ({ canvas }) => {
    const keys = canvas.getAllByRole('button');
    await expect(keys).toHaveLength(12);
    for (const key of keys) {
      const box = key.getBoundingClientRect();
      await waitFor(() => expect(box.width >= 48 && box.height >= 48).toBe(true));
    }
  },
};
