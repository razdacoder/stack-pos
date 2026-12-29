import type { SyncStatus } from '@stackpos/core';
import { Banner, Button } from '@stackpos/ui';
import { useEffect, useRef, useState } from 'react';
import { PrinterDialog } from './PrinterDialog.js';
import { useReceiptPrinter } from './ReceiptPrinterProvider.js';
import { ReceiptsDialog } from './ReceiptsDialog.js';
import { useOpenDrawer } from './use-open-drawer.js';

const NOTE_STAYS_MS = 5000;

export interface DrawerNote {
  readonly status: 'success' | 'error';
  readonly title: string;
}

/** What came of Open drawer. In the page and not over it: a toast would cover Pay (spec 0010, AC-9). */
export function DrawerNotice({ note, onClose }: { note: DrawerNote | undefined; onClose: () => void }) {
  useEffect(() => {
    // An error stays until someone closes it: they may be looking at the drawer.
    if (note?.status !== 'success') return;
    const timer = setTimeout(onClose, NOTE_STAYS_MS);
    return () => clearTimeout(timer);
  }, [note, onClose]);
  return (
    <div aria-live="polite">
      {note && <Banner container="section" status={note.status} title={note.title} isDismissable onDismiss={onClose} />}
    </div>
  );
}

/** Receipts, Printer and Open drawer, in the status bar while someone is logged in. */
export function PrinterButtons({
  till,
  onDrawerNote,
}: {
  till: NonNullable<SyncStatus['till']>;
  onDrawerNote: (note: DrawerNote | undefined) => void;
}) {
  const { settings, canOpenDrawer } = useReceiptPrinter();
  const [shown, setShown] = useState<'receipts' | 'printer' | null>(null);
  const { open, isOpening } = useOpenDrawer();
  // The note is about the person who pressed, so it goes when they do, also when the answer comes after that.
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
      onDrawerNote(undefined);
    };
  }, [onDrawerNote]);

  async function openDrawer() {
    onDrawerNote(undefined);
    const problem = await open();
    if (!isHere.current) return;
    onDrawerNote(
      problem
        ? { status: 'error', title: problem }
        : { status: 'success', title: 'The drawer was opened. It is noted under your name.' },
    );
  }

  return (
    <>
      {canOpenDrawer && <Button label="Open drawer" isLoading={isOpening} onClick={() => void openDrawer()} />}
      <Button label="Receipts" onClick={() => setShown('receipts')} />
      <Button label={settings ? 'Printer' : 'Printer: Not set up'} onClick={() => setShown('printer')} />
      <ReceiptsDialog isOpen={shown === 'receipts'} onOpenChange={(isOpen) => setShown(isOpen ? 'receipts' : null)} />
      <PrinterDialog
        till={till}
        isOpen={shown === 'printer'}
        onOpenChange={(isOpen) => setShown(isOpen ? 'printer' : null)}
      />
    </>
  );
}
