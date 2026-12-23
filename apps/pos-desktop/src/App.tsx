import type { AppInfo } from '@stackpos/core';
import { Banner, BrandMark, Heading, Text, VStack } from '@stackpos/ui';
import { useEffect, useState } from 'react';
import { callCommand } from './lib/commands.js';
import { ModuleHostProvider, ModuleScreens } from './module-host/ModuleHostProvider.js';

// Placeholder shell: the selling screens arrive with feature 10 (first sale thread).
// It proves the webview to Rust bridge works through a typed Tauri command.
export function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    callCommand('app_info').then(setInfo, (reason: unknown) =>
      setError(reason instanceof Error ? reason.message : String(reason)),
    );
  }, []);

  return (
    <VStack as="main" gap={3} padding={8} align="center" justify="center" className="min-h-screen bg-body text-primary">
      <BrandMark size="large" />
      <Heading level={1}>Stackpos Till</Heading>
      {info && (
        <Text as="p" color="secondary">
          Core {info.version} on {info.os} ({info.arch})
        </Text>
      )}
      {error && <Banner role="alert" status="error" title={`Could not reach the till core: ${error}`} />}
      <ModuleHostProvider>
        <ModuleScreens />
      </ModuleHostProvider>
    </VStack>
  );
}
