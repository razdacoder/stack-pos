import { decimalSeparator } from '@stackpos/core';
import { useMemo, useRef } from 'react';
import { useBranding } from '../../branding/BrandingProvider.js';
import { DIGIT_CELLS, KeypadGrid, type KeypadCell } from '../keypad/KeypadGrid.js';
import { usePhysicalKeys, type KeypadKey } from '../keypad/physical-keys.js';

export interface TillKeypadMessages {
  /** The group's name, read before its keys. */
  label: string;
  clear: string;
  backspace: string;
  confirm: string;
}

export interface TillKeypadProps {
  /** The entry so far: digits, and one decimal point (the locale's) when `allowDecimal` is on. */
  value: string;
  /** Called with the new entry after each key. Parse it with core (`parseMoneyInput`) for an amount. */
  onChange: (value: string) => void;
  /** Called by the confirm key and by Enter. Without it there is no confirm key. */
  onConfirm?: () => void;
  /** Show a decimal point key (amounts, weights). Default `false` (quantities). */
  allowDecimal?: boolean;
  /** Show a `00` key, for cash amounts. Default `false`. */
  hasDoubleZero?: boolean;
  /** The longest entry, in characters. Default 12. */
  maxLength?: number;
  isDisabled?: boolean;
  /** Take digits, the decimal point, Backspace, Delete and Enter from the physical keyboard. Default `true`. */
  hasKeyboard?: boolean;
  /** Overrides for Storybook and tests; normally the business locale supplies the decimal point. */
  locale?: string;
  /** Replaces the English defaults, for translation. */
  messages?: Partial<TillKeypadMessages>;
}

const DEFAULT_MESSAGES: TillKeypadMessages = {
  label: 'Keypad',
  clear: 'Clear',
  backspace: 'Delete last digit',
  confirm: 'Enter',
};

/**
 * The till's number pad for quantities and amounts (spec 0005, AC-7). It edits a plain entry string,
 * so the caller decides what it means and parses it with core; it never makes a number itself. Works
 * by touch, the top row and the numeric keypad, with Backspace, Delete (clear) and Enter (confirm).
 */
export function TillKeypad({
  value,
  onChange,
  onConfirm,
  allowDecimal = false,
  hasDoubleZero = false,
  maxLength = 12,
  isDisabled = false,
  hasKeyboard = true,
  locale,
  messages,
}: TillKeypadProps) {
  const text = { ...DEFAULT_MESSAGES, ...messages };
  const branding = useBranding();
  const separator = useMemo(() => decimalSeparator(locale ?? branding.locale), [locale, branding.locale]);
  const root = useRef<HTMLFieldSetElement>(null);

  const append = (characters: string): boolean => {
    const next = value + characters;
    if (next.length > maxLength) return true;
    onChange(next);
    return true;
  };

  const press = (key: KeypadKey): boolean => {
    if (isDisabled) return false;
    switch (key.kind) {
      case 'digit':
        return append(key.digit);
      case 'decimal':
        if (!allowDecimal) return false;
        return value.includes(separator) ? true : append(value === '' ? `0${separator}` : separator);
      case 'backspace':
        if (value !== '') onChange(value.slice(0, -1));
        return true;
      case 'clear':
        if (value !== '') onChange('');
        return true;
      case 'confirm':
        if (!onConfirm) return false;
        onConfirm();
        return true;
    }
  };

  usePhysicalKeys(root, hasKeyboard && !isDisabled, press);

  const leftOfZero: KeypadCell | null = allowDecimal
    ? { key: { kind: 'decimal' }, text: separator }
    : hasDoubleZero
      ? { key: { kind: 'digit', digit: '00' }, text: '00' }
      : null;
  const cells: KeypadCell[] = [
    ...DIGIT_CELLS,
    ...(leftOfZero ? [leftOfZero] : []),
    { key: { kind: 'digit', digit: '0' }, text: '0', ...(leftOfZero ? {} : { span: 2 as const }) },
    { key: { kind: 'backspace' }, text: text.backspace },
    { key: { kind: 'clear' }, text: text.clear, ...(onConfirm ? {} : { span: 3 as const }) },
    ...(onConfirm
      ? [{ key: { kind: 'confirm' as const }, text: text.confirm, variant: 'primary' as const, span: 2 as const }]
      : []),
  ];

  return (
    <fieldset ref={root} className="m-0 min-w-0 border-0 p-0" data-stackpos-till-keypad="">
      <legend className="sr-only">{text.label}</legend>
      <KeypadGrid cells={cells} onPress={press} isDisabled={isDisabled} />
    </fieldset>
  );
}
