import { Banner, BrandMark, Heading, Spinner, VStack } from '@stackpos/ui';
import { useState } from 'react';
import { TillStaffProvider } from './login/TillStaffProvider.js';
import { ModuleHostProvider } from './module-host/ModuleHostProvider.js';
import { KeychainScreen } from './pairing/KeychainScreen.js';
import { LockedScreen } from './pairing/LockedScreen.js';
import { LostDataScreen } from './pairing/LostDataScreen.js';
import { PairingScreen } from './pairing/PairingScreen.js';
import { ReceiptPrinterProvider } from './printing/ReceiptPrinterProvider.js';
import { SaleProvider } from './selling/SaleProvider.js';
import { SellingScreen } from './selling/SellingScreen.js';
import { SyncStatusProvider, useSyncStatus, type SyncSource } from './sync-status/SyncStatusProvider.js';

/** Before the till core has answered, or when it can't. */
function Starting({ error }: { error: string | null }) {
  return (
    <VStack as="main" gap={4} padding={8} align="center" justify="center" className="min-h-screen bg-body text-primary">
      <BrandMark size="large" />
      <Heading level={1}>Stackpos Till</Heading>
      {error ? (
        <Banner
          status="error"
          title={`Could not reach the till core: ${error}`}
          description="Close Stackpos Till and open it again. Your sales are safe on this computer."
        />
      ) : (
        <Spinner aria-label="Starting the till" />
      )}
    </VStack>
  );
}

/** Picks the screen from the till's state (spec 0008). */
function TillScreens() {
  const { status, error } = useSyncStatus();
  const [pairingAgain, setPairingAgain] = useState(false);
  if (!status) return <Starting error={error} />;
  switch (status.state) {
    case 'unpaired':
      return <PairingScreen status={status} />;
    case 'locked':
      return <LockedScreen status={status} />;
    case 'store_unreadable':
      return <LostDataScreen status={status} />;
    case 'keychain_unavailable':
      return <KeychainScreen />;
    default:
      return pairingAgain && status.block === 'till_unknown' ? (
        <PairingScreen status={status} onCancel={() => setPairingAgain(false)} />
      ) : (
        <SellingScreen status={status} onPairAgain={() => setPairingAgain(true)} />
      );
  }
}

export function App({ source }: { source?: SyncSource }) {
  return (
    <SyncStatusProvider {...(source ? { source } : {})}>
      <ModuleHostProvider>
        <TillStaffProvider>
          <ReceiptPrinterProvider>
            <SaleProvider>
              <TillScreens />
            </SaleProvider>
          </ReceiptPrinterProvider>
        </TillStaffProvider>
      </ModuleHostProvider>
    </SyncStatusProvider>
  );
}
