import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent as baseUserEvent, waitFor, within } from 'storybook/test';
import { Button, Dialog, DialogHeader, Text, TextInput, VStack } from '../../index.js';
import { acceptsScan, useScan } from '../ScannerProvider.js';
import { scriptBurst } from './scripted-keys.js';

// Spec 0005 AC-9 with scripted bursts: a scanner types fast and ends with Enter; a person types slowly.
// Bursts are scripted with exact key times (`scriptBurst`), so they never depend on how fast the test
// machine renders; one story also types for real, slowly, as a person does.

const slow = baseUserEvent.setup({ delay: 60 });

function Register({ onScan, onSubmit }: { onScan: (code: string) => void; onSubmit: () => void }) {
  const [search, setSearch] = useState('milk');
  const [barcode, setBarcode] = useState('');
  const [dialog, setDialog] = useState(false);
  const [last, setLast] = useState('none');
  useScan((code) => {
    setLast(`screen:${code}`);
    onScan(code);
  });
  return (
    <VStack gap={3}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <TextInput label="Search" value={search} onChange={setSearch} />
      </form>
      <div {...acceptsScan}>
        <TextInput label="Barcode" value={barcode} onChange={setBarcode} />
      </div>
      <Button label="Count stock" variant="secondary" onClick={() => setDialog(true)} />
      <Text data-testid="last">{last}</Text>
      <Dialog isOpen={dialog} onOpenChange={setDialog}>
        <DialogHeader title="Count stock" onOpenChange={setDialog} />
        <CountScans onScan={(code) => setLast(`dialog:${code}`)} />
        <Text>Scan each item.</Text>
      </Dialog>
    </VStack>
  );
}

function CountScans({ onScan }: { onScan: (code: string) => void }) {
  useScan(onScan);
  return null;
}

const meta = {
  component: Register,
  args: { onScan: fn(), onSubmit: fn() },
  globals: { density: 'touch' },
} satisfies Meta<typeof Register>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A scan while typing in Search: delivered once, the field goes back to "milk", and Enter does not submit. */
export const ScanIntoField: Story = {
  play: async ({ args, canvas }) => {
    const search = canvas.getByRole('textbox', { name: 'Search' });
    search.focus();
    scriptBurst('5901234123457', 8);
    await expect(args.onScan).toHaveBeenCalledExactlyOnceWith('5901234123457');
    await waitFor(() => expect(search).toHaveValue('milk'));
    await expect(args.onSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(canvas.getByTestId('last')).toHaveTextContent('screen:5901234123457'));
  },
};

/** A person typing the same characters is left alone: the text stays and Enter submits. */
export const HumanTyping: Story = {
  play: async ({ args, canvas }) => {
    const search = canvas.getByRole('textbox', { name: 'Search' });
    await slow.clear(search);
    await slow.type(search, '590123{Enter}');
    await expect(search).toHaveValue('590123');
    await expect(args.onSubmit).toHaveBeenCalledOnce();
    await expect(args.onScan).not.toHaveBeenCalled();
  },
};

/** The same keys scripted 60ms apart: typed into the field, and Enter submits. */
export const ScriptedSlowBurst: Story = {
  play: async ({ args, canvas }) => {
    const search = canvas.getByRole('textbox', { name: 'Search' });
    search.focus();
    scriptBurst('5901234123457', 60);
    await waitFor(() => expect(search).toHaveValue('milk5901234123457'));
    await expect(args.onScan).not.toHaveBeenCalled();
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

/** The edge of the rule: 30ms apart is a scan, 31ms is typing. */
export const GapBoundary: Story = {
  play: async ({ args, canvas }) => {
    const search = canvas.getByRole('textbox', { name: 'Search' });
    search.focus();
    scriptBurst('123456', 31);
    await expect(args.onScan).not.toHaveBeenCalled();
    scriptBurst('654321', 30, { startMs: 50_000 });
    await expect(args.onScan).toHaveBeenCalledExactlyOnceWith('654321');
    await waitFor(() => expect(search).toHaveValue('milk123456'));
  },
};

/** Fewer than 6 characters is not a scan, however fast. */
export const ShortBurst: Story = {
  play: async ({ args, canvas }) => {
    const search = canvas.getByRole('textbox', { name: 'Search' });
    search.focus();
    scriptBurst('12345', 5);
    await waitFor(() => expect(search).toHaveValue('milk12345'));
    await expect(args.onScan).not.toHaveBeenCalled();
    await expect(args.onSubmit).toHaveBeenCalledOnce();
  },
};

/** A field that opts in with `acceptsScan` takes the code as its value. */
export const AcceptsScan: Story = {
  play: async ({ args, canvas }) => {
    const barcode = canvas.getByRole('textbox', { name: 'Barcode' });
    barcode.focus();
    scriptBurst('9780141036144', 8);
    await waitFor(() => expect(barcode).toHaveValue('9780141036144'));
    await expect(args.onScan).toHaveBeenCalledExactlyOnceWith('9780141036144');
  },
};

/** With nothing focused the scan still arrives. */
export const NoFocusedField: Story = {
  play: async ({ args }) => {
    scriptBurst('ABC-123456', 8);
    await expect(args.onScan).toHaveBeenCalledExactlyOnceWith('ABC-123456');
  },
};

/** An open dialog's handler gets the scan, not the screen's. */
export const InnermostHandler: Story = {
  play: async ({ args, canvas, canvasElement }) => {
    await slow.click(canvas.getByRole('button', { name: 'Count stock' }));
    await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: 'Count stock' });
    scriptBurst('5901234123457', 8);
    await waitFor(() => expect(canvas.getByTestId('last')).toHaveTextContent('dialog:5901234123457'));
    await expect(args.onScan).not.toHaveBeenCalled();
  },
};

export const Dark: Story = { globals: { mode: 'dark', density: 'touch' } };

export const Contrast: Story = { globals: { mode: 'contrast', density: 'touch' } };
