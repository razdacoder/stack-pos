import { formatPairingCode, type TillListState } from '@stackpos/core';
import { Banner, Button, Dialog, DialogHeader, HStack, Text, VStack } from '@stackpos/ui';

/** A code as the page holds it, until the dialog closes. The server never shows it again. */
export interface ShownCode {
  readonly tillId: string;
  readonly tillName: string;
  readonly pairingCode: string;
  readonly expiresAt: string;
}

const clockTime = (at: string) =>
  new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(at));

/** Shows a new pairing code once, and says so when the till has used it (spec 0008, AC-1). */
export function PairingCodeDialog({
  code,
  state,
  onClose,
}: {
  code: ShownCode;
  /** The till's state now; the page keeps it fresh. */
  state: TillListState | undefined;
  onClose: () => void;
}) {
  return (
    <Dialog isOpen onOpenChange={onClose} purpose="form" width="min(30rem, 92vw)">
      <DialogHeader title={`Pair ${code.tillName}`} onOpenChange={onClose} />
      <VStack gap={4} paddingInline={5} paddingBlockEnd={5}>
        {state === 'active' ? (
          <Banner status="success" title={`${code.tillName} is paired`} description="It is getting its products now." />
        ) : (
          <>
            <Text as="p">On that computer, open Stackpos Till and type this server&apos;s address and this code:</Text>
            <output
              aria-label="Pairing code"
              className="rounded-lg bg-muted p-4 text-center font-mono text-4xl font-semibold tracking-widest"
            >
              {formatPairingCode(code.pairingCode)}
            </output>
            <Text as="p" color="secondary">
              It works once, until {clockTime(code.expiresAt)}. You won&apos;t see it again after you close this, but
              you can always make a new one.
            </Text>
          </>
        )}
        <HStack justify="end">
          <Button label="Done" variant="primary" onClick={onClose} />
        </HStack>
      </VStack>
    </Dialog>
  );
}
