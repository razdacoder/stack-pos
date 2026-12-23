import { useEffect, useState, type ReactNode } from 'react';
import { RegistryContext } from './context.js';
import { ShortcutRegistry, type RegisteredShortcut } from './registry.js';
import { ShortcutHelp, type ShortcutHelpMessages } from './ShortcutHelp.js';
import { isDevelopment, isTextField } from './text-field.js';

export interface ShortcutProviderProps {
  children: ReactNode;
  /** Help sheet text, in English by default. */
  helpMessages?: Partial<ShortcutHelpMessages>;
}

/**
 * The shortcut root (spec 0005, AC-8), mounted by `StackposUiProvider`. One `keydown` listener on the
 * window dispatches to the active shortcut. F1 opens the help sheet from anywhere, `?` opens it when
 * focus is not in a text field, and the sheet lists what was active when it opened.
 */
export function ShortcutProvider({ children, helpMessages }: ShortcutProviderProps) {
  const [registry] = useState(() => new ShortcutRegistry(isDevelopment()));
  const [help, setHelp] = useState<RegisteredShortcut[] | null>(null);

  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const inTextField = isTextField(event.target);
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
      const wantsHelp = (event.key === 'F1' && plain) || (event.key === '?' && plain && !inTextField);
      if (wantsHelp) {
        event.preventDefault();
        setHelp((open) => open ?? registry.active());
        return;
      }
      const shortcut = registry.match(event, inTextField);
      if (shortcut) {
        event.preventDefault();
        shortcut.onTrigger(event);
      }
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [registry]);

  return (
    <RegistryContext value={registry}>
      {children}
      <ShortcutHelp
        shortcuts={help ?? []}
        isOpen={help !== null}
        onClose={() => setHelp(null)}
        {...(helpMessages ? { messages: helpMessages } : {})}
      />
    </RegistryContext>
  );
}
