import { useEffect, useRef, type RefObject } from 'react';

/** A key a keypad understands, from a touch press or a physical keyboard. */
export type KeypadKey =
  | { kind: 'digit'; digit: string }
  | { kind: 'decimal' }
  | { kind: 'backspace' }
  | { kind: 'clear' }
  | { kind: 'confirm' };

const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'range', 'color']);

/** True for a field that takes typed text, where keys belong to the field, not to a keypad. */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

/**
 * Reads a physical key as a keypad key: the top row digits and the numeric keypad (with or without
 * Num Lock), `.` and `,` as the decimal point, Backspace, Delete as clear, and Enter as confirm.
 */
export function keypadKeyFrom(event: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey'>): KeypadKey | null {
  if (/^\d$/.test(event.key)) return { kind: 'digit', digit: event.key };
  const numpad = /^Numpad(\d)$/.exec(event.code);
  if (numpad?.[1] && !event.shiftKey) return { kind: 'digit', digit: numpad[1] };
  if (event.key === '.' || event.key === ',' || event.code === 'NumpadDecimal') return { kind: 'decimal' };
  if (event.key === 'Backspace') return { kind: 'backspace' };
  if (event.key === 'Delete') return { kind: 'clear' };
  if (event.key === 'Enter') return { kind: 'confirm' };
  return null;
}

/**
 * Feeds physical key presses to a keypad while it is mounted and enabled. Keys typed into a text field
 * outside the keypad stay with that field, and keys with Ctrl, Alt or Meta are left alone, so browser
 * and app shortcuts keep working. Enter on a focused button presses that button, as usual. `onKey`
 * returns whether it used the key; a used key has its default action stopped.
 */
export function usePhysicalKeys(
  root: RefObject<HTMLElement | null>,
  enabled: boolean,
  onKey: (key: KeypadKey) => boolean,
): void {
  const handler = useRef(onKey);
  useEffect(() => {
    handler.current = onKey;
  });

  useEffect(() => {
    if (!enabled) return undefined;
    const listen = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return;
      const inside = event.target instanceof Node && Boolean(root.current?.contains(event.target));
      if (isTextField(event.target) && !inside) return;
      const key = keypadKeyFrom(event);
      if (!key) return;
      if (key.kind === 'confirm' && event.target instanceof HTMLButtonElement) return;
      if (handler.current(key)) event.preventDefault();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [enabled, root]);
}
