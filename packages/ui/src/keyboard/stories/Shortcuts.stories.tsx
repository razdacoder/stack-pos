import type { Meta, StoryObj } from '@storybook/react-vite';
import { Component, useState, type ReactNode } from 'react';
import { expect, waitFor, within } from 'storybook/test';
import { Button, Dialog, DialogHeader, Text, TextInput, VStack } from '../../index.js';
import { ShortcutScope, useShortcut } from '../ShortcutScope.js';

// Spec 0005 AC-8: shortcuts by screen scope, overlays on top, text fields left alone unless global,
// F1 and ? open the help sheet, and two shortcuts on the same keys in one scope fail in development.

function SaleScreen() {
  const [log, setLog] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [dialog, setDialog] = useState(false);
  const add = (entry: string) => setLog((entries) => [...entries, entry]);
  return (
    <ShortcutScope name="sale">
      <Shortcuts onHold={() => add('hold')} onPay={() => add('pay')} onNext={() => add('next')} />
      <VStack gap={3}>
        <TextInput label="Note" value={note} onChange={setNote} />
        <Button label="Open payment" variant="secondary" onClick={() => setDialog(true)} />
        <Text data-testid="log">{log.join(',') || 'none'}</Text>
      </VStack>
      <Dialog isOpen={dialog} onOpenChange={setDialog}>
        <DialogHeader title="Payment" onOpenChange={setDialog} />
        <PaymentShortcuts onCash={() => add('cash')} />
        <Text>Press F2 to take cash.</Text>
      </Dialog>
    </ShortcutScope>
  );
}

function Shortcuts({ onHold, onPay, onNext }: { onHold: () => void; onPay: () => void; onNext: () => void }) {
  useShortcut({ id: 'sale.hold', keys: 'F2', label: 'Hold the sale', onTrigger: onHold });
  useShortcut({ id: 'sale.pay', keys: 'F9', label: 'Take payment', global: true, onTrigger: onPay });
  useShortcut({ id: 'sale.next', keys: 'n', label: 'Next line', onTrigger: onNext });
  return null;
}

function PaymentShortcuts({ onCash }: { onCash: () => void }) {
  useShortcut({ id: 'payment.cash', keys: 'F2', label: 'Take cash', onTrigger: onCash });
  return null;
}

const meta = { component: SaleScreen } satisfies Meta<typeof SaleScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

const body = (element: HTMLElement) => within(element.ownerDocument.body);

/** The screen's shortcuts fire; an open dialog's scope takes over, and closing it gives them back. */
export const Scopes: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.keyboard('{F2}n');
    await expect(canvas.getByTestId('log')).toHaveTextContent('hold,next');
    await userEvent.click(canvas.getByRole('button', { name: 'Open payment' }));
    await body(canvasElement).findByRole('dialog', { name: 'Payment' });
    await userEvent.keyboard('{F2}n');
    await expect(canvas.getByTestId('log')).toHaveTextContent('hold,next,cash');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body(canvasElement).queryByRole('dialog')).toBeNull());
    await userEvent.keyboard('{F2}');
    await expect(canvas.getByTestId('log')).toHaveTextContent('hold,next,cash,hold');
  },
};

/** Typing in a text field never triggers a plain shortcut; a global one (F9) still works there. */
export const TextFields: Story = {
  play: async ({ canvas, userEvent }) => {
    const note = canvas.getByRole('textbox', { name: 'Note' });
    await userEvent.type(note, 'no');
    await expect(note).toHaveValue('no');
    await userEvent.keyboard('{F9}');
    await expect(canvas.getByTestId('log')).toHaveTextContent('pay');
    await expect(canvas.getByTestId('log')).not.toHaveTextContent('next');
  },
};

/** F1 opens the help sheet with every active shortcut in Kbd labels; Escape closes it and focus returns. */
export const HelpSheet: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const opener = canvas.getByRole('button', { name: 'Open payment' });
    opener.focus();
    await userEvent.keyboard('{F1}');
    const sheet = await body(canvasElement).findByRole('dialog', { name: 'Keyboard shortcuts' });
    for (const label of ['Hold the sale', 'Take payment', 'Next line', 'Show keyboard shortcuts']) {
      await waitFor(() => expect(within(sheet).getByText(label)).toBeVisible());
    }
    await expect(sheet.querySelectorAll('.astryx-kbd').length).toBeGreaterThanOrEqual(5);
    // The screen's shortcuts stay quiet under the sheet.
    await userEvent.keyboard('{F2}');
    await expect(canvas.getByTestId('log')).toHaveTextContent('none');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body(canvasElement).queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  },
};

/** `?` opens the sheet too, but typed in a text field it is just a question mark. */
export const QuestionMark: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const note = canvas.getByRole('textbox', { name: 'Note' });
    await userEvent.type(note, 'why?');
    await expect(note).toHaveValue('why?');
    await expect(body(canvasElement).queryByRole('dialog')).toBeNull();
    note.blur();
    await userEvent.keyboard('?');
    await body(canvasElement).findByRole('dialog', { name: 'Keyboard shortcuts' });
  },
};

/** The sheet left open after the play, so the axe check runs on it in each mode. */
const helpOpen: Story = {
  play: async ({ canvasElement, userEvent }) => {
    await userEvent.keyboard('{F1}');
    await body(canvasElement).findByRole('dialog', { name: 'Keyboard shortcuts' });
  },
};

export const HelpLight: Story = { ...helpOpen };
export const HelpDark: Story = { ...helpOpen, globals: { mode: 'dark' } };
export const HelpContrast: Story = { ...helpOpen, globals: { mode: 'contrast' } };
export const HelpTouch: Story = { ...helpOpen, globals: { density: 'touch' } };

class CatchError extends Component<{ children: ReactNode }, { message: string | null }> {
  override state = { message: null };
  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? `${error.name}: ${error.message}` : String(error) };
  }
  override render() {
    return this.state.message ? <p role="alert">{this.state.message}</p> : this.props.children;
  }
}

function Clash() {
  useShortcut({ id: 'sale.hold', keys: 'F2', label: 'Hold the sale', onTrigger: () => undefined });
  useShortcut({ id: 'sale.discount', keys: 'f2', label: 'Discount', onTrigger: () => undefined });
  return <Text>Two shortcuts on F2</Text>;
}

/** Two shortcuts on the same keys in one scope throw in development, so a test that mounts them fails. */
export const Conflict: Story = {
  render: () => (
    <CatchError>
      <ShortcutScope name="sale">
        <Clash />
      </ShortcutScope>
    </CatchError>
  ),
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'ShortcutConflictError: Shortcuts "sale.hold" and "sale.discount" both use f2 in scope "sale".',
    );
  },
};
