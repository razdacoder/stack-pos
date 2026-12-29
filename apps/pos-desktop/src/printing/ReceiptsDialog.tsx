import { orderNumber, safeCountSchema, type OrderId, type TillOrderSummary } from '@stackpos/core';
import {
  Banner,
  Button,
  Dialog,
  DialogHeader,
  EmptyState,
  MoneyText,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  useBranding,
  VStack,
} from '@stackpos/ui';
import { useState } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { callCommand } from '../lib/commands.js';
import { useLiveCommand } from '../lib/use-live-command.js';
import { formatMoment } from '../sync-status/sync-view.js';
import { outcomeText, printReceipt } from './print-jobs.js';
import { useReceiptPrinter } from './ReceiptPrinterProvider.js';

const lastSales = () => callCommand('list_orders', { ownSales: true, limit: safeCountSchema.parse(50) });

interface Pressed {
  readonly orderId: OrderId;
  readonly number: string;
  /** Absent while it prints. */
  readonly result?: { readonly isGood: boolean; readonly text: string };
}

function Sales({ sales }: { sales: readonly TillOrderSummary[] }) {
  const { settings } = useReceiptPrinter();
  const { locale } = useBranding();
  const [pressed, setPressed] = useState<Pressed>();
  const isPrinting = pressed !== undefined && !pressed.result;

  async function print(sale: TillOrderSummary) {
    if (!settings || isPrinting) return;
    const now = { orderId: sale.orderId, number: orderNumber(sale.tillCode, sale.orderSeq) };
    setPressed(now);
    let result: Pressed['result'];
    try {
      const { outcome, copy } = await printReceipt(sale.orderId, settings);
      result = { isGood: true, text: `${outcomeText(outcome)}${copy ? ', marked as a copy' : ''}.` };
    } catch (reason) {
      result = { isGood: false, text: commandMessage(reason) };
    }
    setPressed({ ...now, result });
  }

  return (
    <VStack gap={4}>
      {!settings && (
        <Banner status="info" title="No printer is set up" description="Set one up under Printer to print a receipt." />
      )}
      <div aria-live="polite">
        {pressed?.result && (
          <Banner
            status={pressed.result.isGood ? 'success' : 'error'}
            title={`${pressed.number}: ${pressed.result.text}`}
          />
        )}
      </div>
      <Table aria-label="Last sales of this till">
        <TableHeader>
          <TableRow>
            <TableHeaderCell>Sale</TableHeaderCell>
            <TableHeaderCell>Time</TableHeaderCell>
            <TableHeaderCell className="text-end">Total</TableHeaderCell>
            <TableHeaderCell>
              <span className="sr-only">Receipt</span>
            </TableHeaderCell>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sales.map((sale) => {
            const number = orderNumber(sale.tillCode, sale.orderSeq);
            return (
              <TableRow key={sale.orderId}>
                <TableCell>
                  <Text hasTabularNumbers className="whitespace-nowrap">
                    {number}
                  </Text>
                </TableCell>
                <TableCell>{formatMoment(sale.occurredAt, locale)}</TableCell>
                <TableCell className="text-end">
                  <MoneyText amount={sale.total} />
                </TableCell>
                <TableCell className="text-end">
                  {settings && (
                    <Button
                      label={`Print ${number}`}
                      isDisabled={isPrinting && pressed.orderId !== sale.orderId}
                      isLoading={isPrinting && pressed.orderId === sale.orderId}
                      onClick={() => void print(sale)}
                    >
                      Print
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </VStack>
  );
}

function LastSales() {
  const { data, error, reload } = useLiveCommand(lastSales, 'orders_changed');
  if (error) return <Banner status="error" title={error} endContent={<Button label="Try again" onClick={reload} />} />;
  if (!data) return <Spinner aria-label="Loading the last sales" />;
  if (data.orders.length === 0) {
    return <EmptyState title="No sales yet" description="Sales made at this till show here, newest first." />;
  }
  return <Sales sales={data.orders} />;
}

/** This till's last 50 sales, to print again. Works with no network (spec 0010, AC-13). */
export function ReceiptsDialog({ isOpen, onOpenChange }: { isOpen: boolean; onOpenChange: (isOpen: boolean) => void }) {
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width="min(44rem, 94vw)">
      <DialogHeader title="Receipts" subtitle="The last 50 sales of this till" onOpenChange={onOpenChange} />
      <VStack gap={0} paddingInline={5} paddingBlockEnd={5}>
        {isOpen && <LastSales />}
      </VStack>
    </Dialog>
  );
}
