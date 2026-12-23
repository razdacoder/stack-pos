import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ScopeContext } from './context.js';
import { DEFAULT_SCAN_RULES, ScanDetector, type ScanRules } from './scan-detector.js';
import { isTextField } from './text-field.js';

/** Spread on a field, or on an element around it, to let a scan become the field's value. */
export const acceptsScan = { 'data-accepts-scan': '' } as const;

type ScanHandler = (code: string) => void;

interface HandlerEntry {
  handler: { current: ScanHandler };
  depth: number;
  order: number;
}

interface ScannerRegistry {
  add: (entry: Omit<HandlerEntry, 'order'>) => () => void;
}

const ScannerContext = createContext<ScannerRegistry | null>(null);

/** Writes a field's value the way the browser would, so React controlled inputs see the change. */
function setFieldValue(field: HTMLElement, value: string): void {
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    const prototype = field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, value);
  } else {
    field.textContent = value;
  }
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

function fieldValue(field: HTMLElement): string {
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement
    ? field.value
    : (field.textContent ?? '');
}

export interface ScannerProviderProps extends Partial<ScanRules> {
  children: ReactNode;
}

/**
 * The scanner guard (spec 0005, AC-9), mounted by `StackposUiProvider`. It listens to `keydown` in the
 * capture phase and spots a scanner burst: at least `minLength` printable characters, each within
 * `maxGapMs` of the last, ended by a terminator. Then it stops the Enter (so nothing submits), puts
 * the focused text field back to its value before the burst (or, if the field opts in with
 * `acceptsScan`, makes the code its value), and calls the innermost `useScan` handler with the code.
 * Human typing passes through untouched, and keys during IME composition are ignored.
 */
export function ScannerProvider({
  minLength = DEFAULT_SCAN_RULES.minLength,
  maxGapMs = DEFAULT_SCAN_RULES.maxGapMs,
  terminators = DEFAULT_SCAN_RULES.terminators,
  children,
}: ScannerProviderProps) {
  const handlers = useRef<HandlerEntry[]>([]);
  const [registry] = useState<ScannerRegistry>(() => {
    let order = 0;
    return {
      add: (entry) => {
        const full = { ...entry, order: (order += 1) };
        handlers.current.push(full);
        return () => {
          handlers.current = handlers.current.filter((item) => item !== full);
        };
      },
    };
  });
  const terminatorKey = terminators.join('\u0000');

  useEffect(() => {
    const detector = new ScanDetector({ minLength, maxGapMs, terminators: terminatorKey.split('\u0000') });
    let snapshot: { field: HTMLElement; value: string } | null = null;

    const listen = (event: KeyboardEvent) => {
      if (event.isComposing) {
        detector.reset();
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const step = detector.feed(event.key, event.timeStamp);
      if (step.kind === 'burst_started') {
        snapshot = isTextField(event.target) ? { field: event.target, value: fieldValue(event.target) } : null;
        return;
      }
      if (step.kind !== 'scan') return;

      event.preventDefault();
      event.stopPropagation();
      if (snapshot) {
        const accepts = snapshot.field.closest('[data-accepts-scan]') !== null;
        setFieldValue(snapshot.field, accepts ? step.code : snapshot.value);
      }
      snapshot = null;
      let innermost: HandlerEntry | undefined;
      for (const entry of handlers.current) {
        if (
          !innermost ||
          entry.depth > innermost.depth ||
          (entry.depth === innermost.depth && entry.order > innermost.order)
        ) {
          innermost = entry;
        }
      }
      innermost?.handler.current(step.code);
    };
    window.addEventListener('keydown', listen, { capture: true });
    return () => window.removeEventListener('keydown', listen, { capture: true });
  }, [minLength, maxGapMs, terminatorKey]);

  return <ScannerContext value={registry}>{children}</ScannerContext>;
}

/**
 * Receives scanned codes while mounted, active, and in an open scope. When several components listen, the one in the
 * deepest `ShortcutScope` gets the scan (a dialog over a screen), and among equals the latest mounted.
 */
export function useScan(onScan: ScanHandler, { isActive = true }: { isActive?: boolean } = {}): void {
  const registry = useContext(ScannerContext);
  if (!registry) throw new Error('useScan needs StackposUiProvider above it.');
  const scope = useContext(ScopeContext);
  const handler = useRef(onScan);
  useEffect(() => {
    handler.current = onScan;
  });
  const listening = isActive && scope.isActive;
  const { depth } = scope;
  useEffect(() => (listening ? registry.add({ handler, depth }) : undefined), [registry, depth, listening]);
}
