import { useCallback, useState } from 'react';
import { commandMessage } from '../lib/command-messages.js';
import { callCommand } from '../lib/commands.js';

/** Opens the cash drawer without a sale. Rust records who did and when (spec 0010, AC-15). */
export function useOpenDrawer() {
  const [isOpening, setOpening] = useState(false);
  /** Resolves to why it did not open, or null. */
  const open = useCallback(async (): Promise<string | null> => {
    setOpening(true);
    try {
      await callCommand('open_drawer');
      return null;
    } catch (reason) {
      return `The drawer didn't open. ${commandMessage(reason)}`;
    } finally {
      setOpening(false);
    }
  }, []);
  return { open, isOpening };
}
