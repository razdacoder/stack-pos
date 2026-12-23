import { Dialog as AstryxDialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Kbd } from '@astryxdesign/core/Kbd';
import { Text } from '@astryxdesign/core/Text';
import { kbdKeys, type RegisteredShortcut } from './registry.js';
import { ScopeContext } from './context.js';
import { ShortcutScope } from './ShortcutScope.js';

export interface ShortcutHelpMessages {
  title: string;
  /** The help sheet's own row: F1 or ? opens it. */
  help: string;
  /** The Escape row. */
  escape: string;
  /** Shown when the screen has no shortcuts of its own. */
  none: string;
  /** The word between two keys that do the same thing. */
  or: string;
}

const HELP_BASE = { name: 'stackpos-help-base', depth: 10_000, isActive: true };

const DEFAULT_MESSAGES: ShortcutHelpMessages = {
  title: 'Keyboard shortcuts',
  help: 'Show keyboard shortcuts',
  escape: 'Close the top window or menu',
  none: 'This screen has no shortcuts of its own.',
  or: 'or',
};

export interface ShortcutHelpProps {
  /** The shortcuts to list: what was active when the sheet opened. */
  shortcuts: RegisteredShortcut[];
  isOpen: boolean;
  onClose: () => void;
  messages?: Partial<ShortcutHelpMessages>;
}

/**
 * The help sheet F1 and `?` open (spec 0005, AC-8): every active shortcut with its keys in `Kbd`
 * labels, then the shared keys. A dialog, so Escape closes it and focus returns where it was. The
 * provider renders it; apps never need to.
 */
export function ShortcutHelp({ shortcuts, isOpen, onClose, messages }: ShortcutHelpProps) {
  const text = { ...DEFAULT_MESSAGES, ...messages };
  const close = (open: boolean) => {
    if (!open) onClose();
  };
  const rows = [
    ...shortcuts.map((shortcut) => ({ id: shortcut.id, keys: [shortcut.keys], label: shortcut.label })),
    { id: 'stackpos.help', keys: ['F1', '?'], label: text.help },
    { id: 'stackpos.escape', keys: ['Escape'], label: text.escape },
  ];
  return (
    // Its own scope while open, above any screen's however deep, so their shortcuts stay quiet under it.
    <ScopeContext value={HELP_BASE}>
      <ShortcutScope name="stackpos-shortcut-help" isActive={isOpen}>
        <AstryxDialog isOpen={isOpen} onOpenChange={close} width={480}>
          <DialogHeader title={text.title} onOpenChange={close} />
          {shortcuts.length === 0 ? <Text color="secondary">{text.none}</Text> : null}
          <dl className="m-0 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2" data-stackpos-shortcut-help="">
            {rows.map((row) => (
              <div key={row.id} className="contents">
                <dt className="flex items-center gap-1">
                  {row.keys.map((keys, index) => (
                    <span key={keys} className="flex items-center gap-1">
                      {index > 0 ? <Text color="secondary">{text.or}</Text> : null}
                      <Kbd keys={kbdKeys(keys)} />
                    </span>
                  ))}
                </dt>
                <dd className="m-0">
                  <Text>{row.label}</Text>
                </dd>
              </div>
            ))}
          </dl>
        </AstryxDialog>
      </ShortcutScope>
    </ScopeContext>
  );
}
