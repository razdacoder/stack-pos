// The shared keyboard layer (spec 0005, AC-8 and AC-9): shortcuts by scope, the help sheet, and the
// scanner guard. `StackposUiProvider` mounts the providers; screens use the hooks and `ShortcutScope`.
export { kbdKeys, RESERVED_KEYS, ROOT_SCOPE, ShortcutConflictError, type ShortcutDefinition } from './registry.js';
export { DEFAULT_SCAN_RULES, type ScanRules } from './scan-detector.js';
export { acceptsScan, ScannerProvider, useScan, type ScannerProviderProps } from './ScannerProvider.js';
export { ShortcutHelp, type ShortcutHelpMessages, type ShortcutHelpProps } from './ShortcutHelp.js';
export { ShortcutProvider, type ShortcutProviderProps } from './ShortcutProvider.js';
export { ShortcutScope, useActiveShortcuts, useShortcut, type ShortcutScopeProps } from './ShortcutScope.js';
