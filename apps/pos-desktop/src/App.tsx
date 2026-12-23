import type { AppInfo } from '@stackpos/core';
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
      <h1 className="text-2xl font-semibold">Stackpos Till</h1>
      {info && (
        <p className="text-sm text-neutral-600">
          Core {info.version} on {info.os} ({info.arch})
        </p>
      )}
      {error && <p className="text-sm text-red-700">Could not reach the till core: {error}</p>}
      <ModuleHostProvider>
        <ModuleScreens />
      </ModuleHostProvider>
    </main>
  );
}
