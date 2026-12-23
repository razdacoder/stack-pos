import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, waitFor, within } from 'storybook/test';
import { AlertDialog, Button, Dialog, DialogHeader, Text, useToast, VStack } from '../index.js';

// Spec 0005 AC-5 for overlays: Escape closes any overlay and returns focus to the element that opened
// it, and no action is available only on hover. Stories ending with an overlay open let axe check the
// open state in each mode.

function Overlays({ startOpen = 'none' }: { startOpen?: 'none' | 'dialog' | 'alert' }) {
  const [dialog, setDialog] = useState(startOpen === 'dialog');
  const [alert, setAlert] = useState(startOpen === 'alert');
  const showToast = useToast();
  return (
    <VStack gap={3}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <Button label="Hold sale" variant="secondary" onClick={() => setDialog(true)} />
        <Button label="Void sale" variant="secondary" onClick={() => setAlert(true)} />
        <Button
          label="Save"
          variant="secondary"
          onClick={() => showToast({ body: 'Sale held', type: 'info', isAutoHide: false })}
        />
      </div>
      <Dialog isOpen={dialog} onOpenChange={setDialog} purpose="form">
        <DialogHeader title="Hold this sale" onOpenChange={setDialog} />
        <VStack gap={3}>
          <Text>The sale stays on this till until you pick it up again.</Text>
          <Button label="Hold" variant="primary" onClick={() => setDialog(false)} />
        </VStack>
      </Dialog>
      <AlertDialog
        isOpen={alert}
        onOpenChange={setAlert}
        title="Void this sale?"
        description="Every line is removed. This cannot be undone."
        actionLabel="Void sale"
        onAction={() => setAlert(false)}
      />
    </VStack>
  );
}

const meta = { component: Overlays } satisfies Meta<typeof Overlays>;

export default meta;
type Story = StoryObj<typeof meta>;

const page = (element: HTMLElement) => within(element.ownerDocument.body);

/** Escape closes the dialog and focus goes back to the button that opened it. */
export const DialogEscape: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const opener = canvas.getByRole('button', { name: 'Hold sale' });
    await userEvent.click(opener);
    const dialog = await page(canvasElement).findByRole('dialog', { name: 'Hold this sale' });
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(page(canvasElement).queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  },
};

/** The same for the alert dialog, opened from the keyboard. */
export const AlertDialogEscape: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const opener = canvas.getByRole('button', { name: 'Void sale' });
    opener.focus();
    await userEvent.keyboard('{Enter}');
    await page(canvasElement).findByRole('alertdialog', { name: 'Void this sale?' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(page(canvasElement).queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  },
};

/** A toast is announced, stays until dismissed, and its close button is a real, focusable button. */
export const ToastMessage: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Save' }));
    const body = page(canvasElement);
    // Shown on screen, and announced through the viewport's polite live region.
    await waitFor(() => expect(body.getAllByText('Sale held').some((element) => element.checkVisibility())).toBe(true));
    await waitFor(() =>
      expect(canvasElement.ownerDocument.querySelector('[data-astryx-live-region="polite"]')).toHaveTextContent(
        'Sale held',
      ),
    );
    const close = await body.findByRole('button', { name: /dismiss|close/i });
    close.focus();
    await expect(close).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(body.queryByRole('button', { name: /dismiss|close/i })).toBeNull());
  },
};

export const DialogOpenLight: Story = { args: { startOpen: 'dialog' } };
export const DialogOpenDark: Story = { args: { startOpen: 'dialog' }, globals: { mode: 'dark' } };
export const DialogOpenContrast: Story = { args: { startOpen: 'dialog' }, globals: { mode: 'contrast' } };
export const DialogOpenTouch: Story = { args: { startOpen: 'dialog' }, globals: { density: 'touch' } };
export const AlertOpenLight: Story = { args: { startOpen: 'alert' } };
export const AlertOpenDark: Story = { args: { startOpen: 'alert' }, globals: { mode: 'dark' } };
export const AlertOpenContrast: Story = { args: { startOpen: 'alert' }, globals: { mode: 'contrast' } };
export const AlertOpenTouch: Story = { args: { startOpen: 'alert' }, globals: { density: 'touch', mode: 'contrast' } };
