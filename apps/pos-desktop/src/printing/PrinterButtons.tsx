import type { SyncStatus } from '@stackpos/core';
import { Button, useToast } from '@stackpos/ui';
import { useState } from 'react';
import { PrinterDialog } from './PrinterDialog.js';
import { useReceiptPrinter } from './ReceiptPrinterProvider.js';
import { ReceiptsDialog } from './ReceiptsDialog.js';
import { useOpenDrawer } from './use-open-drawer.js';

/** Receipts, Printer and Open drawer, in the status bar while someone is logged in. */
export function PrinterButtons({ till }: { till: NonNullable<SyncStatus['till']> }) {
  const { settings, canOpenDrawer } = useReceiptPrinter();
  const [shown, setShown] = useState<'receipts' | 'printer' | null>(null);
  const { open, isOpening } = useOpenDrawer();
  const toast = useToast();

  async function openDrawer() {
    const problem = await open();
    // An error stays until someone closes it: they may be looking at the drawer.
    if (problem) toast({ type: 'error', body: problem, isAutoHide: false, uniqueID: 'drawer' });
    else toast({ body: 'The drawer was opened. It is noted under your name.', uniqueID: 'drawer' });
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
