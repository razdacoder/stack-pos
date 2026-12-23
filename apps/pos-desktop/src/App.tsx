import type { AppInfo } from '@stackpos/core';
import { BrandMark, Heading, Text } from '@stackpos/ui';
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
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-neutral-50 p-8 text-neutral-900">
      <BrandMark size="large" />
      <Heading level={1}>Stackpos Till</Heading>
      {info && (
        <Text as="p" color="secondary">
          Core {info.version} on {info.os} ({info.arch})
        </Text>
      )}
      {error && <p className="text-sm text-red-700">Could not reach the till core: {error}</p>}
      <ModuleHostProvider>
        <ModuleScreens />
      </ModuleHostProvider>
    </main>
  );
}
