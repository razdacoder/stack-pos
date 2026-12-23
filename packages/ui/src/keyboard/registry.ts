import { matchKeybindingPress, parseKeybinding, type KeybindingPress } from 'tinykeys';

/** The scope a screen's shortcuts belong to when no `ShortcutScope` wraps them. */
export const ROOT_SCOPE = 'root';

/** Keys the shared layer owns: F1 and `?` open the help sheet, Escape closes the top overlay. */
export const RESERVED_KEYS = ['F1', 'Shift+?', '?', 'Escape'] as const;

export interface ShortcutDefinition {
  /** Unique within the app, such as `sale.hold`. */
  id: string;
  /** One key press in `tinykeys` syntax: `F2`, `$mod+K`, `Shift+D`. Sequences are not supported. */
  keys: string;
  /** What it does, in the words the help sheet shows ("Hold the sale"). */
  label: string;
  /** The scope it belongs to; by default the nearest `ShortcutScope`. */
  scope?: string;
  /**
   * Fires whatever scope is on top, and even while focus is in a text field. Keep it for keys that
   * never type text (function keys, combinations with Ctrl or Meta).
   */
  global?: boolean;
  onTrigger: (event: KeyboardEvent) => void;
}

/** A shortcut as the registry holds it. */
export interface RegisteredShortcut extends Omit<ShortcutDefinition, 'scope' | 'global'> {
  scope: string;
  global: boolean;
  /** The key press normalised for comparison: lower case, modifiers sorted. */
  normalized: string;
  press: KeybindingPress;
}

/** Thrown when two shortcuts would answer the same keys, or a feature claims a reserved key. */
export class ShortcutConflictError extends Error {
  override readonly name = 'ShortcutConflictError';
}

/** The normalised form of a single key press, so `Shift+$mod+k` and `$mod+Shift+K` compare equal. */
export function normalizeKeys(keys: string): { normalized: string; press: KeybindingPress } {
  const presses = parseKeybinding(keys);
  const press = presses[0];
  if (!press || presses.length !== 1) {
    throw new ShortcutConflictError(`Shortcut keys must be one key press, got "${keys}"`);
  }
  const [required, optional, key] = press;
  const keyText = typeof key === 'string' ? key.toLowerCase() : `(${key.source})`;
  const modifiers = [...required].map((modifier) => modifier.toLowerCase()).sort();
  const optionalText = optional.length
    ? `[${[...optional]
        .map((m) => m.toLowerCase())
        .sort()
        .join('+')}]`
    : '';
  return { normalized: [...modifiers, optionalText, keyText].filter(Boolean).join('+'), press };
}

const RESERVED = new Set(RESERVED_KEYS.map((keys) => normalizeKeys(keys).normalized));

/** The `Kbd` spelling of `tinykeys` keys: `$mod+K` is `mod+k`. */
export function kbdKeys(keys: string): string {
  return keys
    .split('+')
    .map((part) => (part === '$mod' ? 'mod' : part.length === 1 ? part.toLowerCase() : part))
    .join('+');
}

/** An active scope on the stack. Deeper scopes sit on top; among equals the latest pushed wins. */
interface ScopeEntry {
  token: symbol;
  name: string;
  depth: number;
  order: number;
}

/**
 * The shortcut registry behind `useShortcut` and `ShortcutScope` (spec 0005, AC-8). Scopes form a
 * stack, and only the top scope's shortcuts plus global ones fire. Two shortcuts that could answer the
 * same keys at the same time (same scope, or either one global) are a conflict: in development the
 * second registration throws, so the test that mounts it fails; in production it is logged and ignored.
 */
export class ShortcutRegistry {
  private readonly shortcuts = new Map<string, RegisteredShortcut>();
  private readonly scopes: ScopeEntry[] = [];
  private order = 0;
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(private readonly strict: boolean) {}

  /** Adds a shortcut; returns the function that removes it. */
  register(definition: ShortcutDefinition & { scope: string }): () => void {
    const { normalized, press } = normalizeKeys(definition.keys);
    const shortcut: RegisteredShortcut = {
      ...definition,
      global: definition.global ?? false,
      normalized,
      press,
    };
    const problem = this.conflictFor(shortcut);
    if (problem) {
      if (this.strict) throw new ShortcutConflictError(problem);
      console.error(`[stackpos] ${problem} The later shortcut is ignored.`);
      return () => undefined;
    }
    this.shortcuts.set(shortcut.id, shortcut);
    this.changed();
    return () => {
      if (this.shortcuts.get(shortcut.id) === shortcut) {
        this.shortcuts.delete(shortcut.id);
        this.changed();
      }
    };
  }

  private conflictFor(shortcut: RegisteredShortcut): string | null {
    if (RESERVED.has(shortcut.normalized)) {
      return `Shortcut "${shortcut.id}" claims ${shortcut.keys}, which the shared layer reserves (F1, ?, Escape).`;
    }
    if (this.shortcuts.has(shortcut.id)) return `Shortcut id "${shortcut.id}" is registered twice.`;
    for (const other of this.shortcuts.values()) {
      if (other.normalized !== shortcut.normalized) continue;
      if (other.scope === shortcut.scope || other.global || shortcut.global) {
        const where = other.global || shortcut.global ? 'a global shortcut' : `scope "${shortcut.scope}"`;
        return `Shortcuts "${other.id}" and "${shortcut.id}" both use ${shortcut.keys} in ${where}.`;
      }
    }
    return null;
  }

  /** Pushes a scope at a tree depth; returns the function that pops it. */
  pushScope(name: string, depth: number): () => void {
    const entry: ScopeEntry = { token: Symbol(name), name, depth, order: (this.order += 1) };
    this.scopes.push(entry);
    this.changed();
    return () => {
      const index = this.scopes.indexOf(entry);
      if (index !== -1) {
        this.scopes.splice(index, 1);
        this.changed();
      }
    };
  }

  /** The name of the scope on top: the deepest active one, the latest among equals, else root. */
  topScope(): string {
    let top: ScopeEntry | undefined;
    for (const entry of this.scopes) {
      if (!top || entry.depth > top.depth || (entry.depth === top.depth && entry.order > top.order)) top = entry;
    }
    return top?.name ?? ROOT_SCOPE;
  }

  /** The shortcuts that can fire now: the top scope's plus the global ones, in registration order. */
  active(): RegisteredShortcut[] {
    const top = this.topScope();
    return [...this.shortcuts.values()].filter((shortcut) => shortcut.global || shortcut.scope === top);
  }

  /**
   * The shortcut a key press triggers, if any. Outside a text field any active shortcut may match;
   * inside one only global shortcuts do, so typing is never taken over.
   */
  match(event: KeyboardEvent, inTextField: boolean): RegisteredShortcut | undefined {
    return this.active().find(
      (shortcut) => (shortcut.global || !inTextField) && matchKeybindingPress(event, shortcut.press),
    );
  }

  /** For `useSyncExternalStore`: a number that changes whenever shortcuts or scopes change. */
  snapshot = (): number => this.version;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}
