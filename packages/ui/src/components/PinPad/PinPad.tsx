import { Text } from '@astryxdesign/core/Text';
import { useBranding } from '../../branding/BrandingProvider.js';
import { useId, useRef, useState } from 'react';
import { DIGIT_CELLS, KeypadGrid, type KeypadCell } from '../keypad/KeypadGrid.js';
import { usePhysicalKeys, type KeypadKey } from '../keypad/physical-keys.js';

export interface PinPadMessages {
  /** The group's name, read before its keys. */
  label: string;
  /** The live progress line: how many digits are entered, never which. */
  progress: (entered: number, length: number, locale: string) => string;
  clear: string;
  backspace: string;
}

export interface PinPadProps {
  /** How many digits the PIN has, 4 to 8. Default 4. */
  length?: number;
  /** Called once with the PIN when the last digit is entered; the pad then clears itself. */
  onComplete: (pin: string) => void;
  /** Turns the keys and the physical keyboard off (while a PIN is being checked, say). */
  isDisabled?: boolean;
  /** Take digits, Backspace and Delete from the physical keyboard while mounted. Default `true`. */
  hasKeyboard?: boolean;
  /** A message under the dots after a failed attempt ("Wrong PIN, try again"). */
  error?: string;
  /** Replaces the English defaults, for translation. */
  messages?: Partial<PinPadMessages>;
}

const DEFAULT_MESSAGES: PinPadMessages = {
  label: 'PIN',
  progress: (entered, length, locale) => {
    const number = new Intl.NumberFormat(locale);
    return `${number.format(entered)} of ${number.format(length)} digits entered`;
  },
  clear: 'Clear',
  backspace: 'Delete last digit',
};

/**
 * PIN entry for staff sign in (spec 0005, AC-7). Digits come from the keys, the top row or the numeric
 * keypad. Entered digits are only ever shown as filled dots, and screen readers hear how many are
 * entered ("3 of 4 digits entered"), never which. `onComplete` fires when the PIN is full; checking it
 * and any lockout belong to the caller.
 */
export function PinPad({
  length = 4,
  onComplete,
  isDisabled = false,
  hasKeyboard = true,
  error,
  messages,
}: PinPadProps) {
  if (!Number.isInteger(length) || length < 4 || length > 8) {
    throw new RangeError(`PinPad length must be 4 to 8, got ${length}`);
  }
  const text = { ...DEFAULT_MESSAGES, ...messages };
  const { locale } = useBranding();
  const root = useRef<HTMLFieldSetElement>(null);
  const [pin, setPin] = useState('');
  const errorId = useId();

  const press = (key: KeypadKey): boolean => {
    if (isDisabled) return false;
    if (key.kind === 'digit') {
      const next = pin + key.digit;
      if (next.length === length) {
        setPin('');
        onComplete(next);
      } else {
        setPin(next);
      }
      return true;
    }
    if (key.kind === 'backspace') {
      setPin(pin.slice(0, -1));
      return true;
    }
    if (key.kind === 'clear') {
      setPin('');
      return true;
    }
    return false;
  };

  usePhysicalKeys(root, hasKeyboard && !isDisabled, press);

  const cells: KeypadCell[] = [
    ...DIGIT_CELLS,
    { key: { kind: 'clear' }, text: text.clear },
    { key: { kind: 'digit', digit: '0' }, text: '0' },
    { key: { kind: 'backspace' }, text: text.backspace },
  ];

  return (
    <fieldset
      ref={root}
      {...(error ? { 'aria-describedby': errorId } : {})}
      className="m-0 flex min-w-0 flex-col items-stretch gap-4 border-0 p-0"
      data-stackpos-pin-pad=""
    >
      <legend className="sr-only">{text.label}</legend>
      {/* The dots are the visual mask; the live line below is what assistive tech reads. */}
      <div className="flex justify-center gap-3" aria-hidden="true">
        {Array.from({ length }, (_, index) => (
          <span
            key={index}
            data-filled={index < pin.length ? 'true' : 'false'}
            style={{
              width: 'calc(var(--size-element-sm) / 2.5)',
              height: 'calc(var(--size-element-sm) / 2.5)',
              borderRadius: '50%',
              border: '2px solid var(--color-border-control)',
              background: index < pin.length ? 'var(--color-text-primary)' : 'transparent',
            }}
          />
        ))}
      </div>
      <output className="sr-only">{text.progress(pin.length, length, locale)}</output>
      {error ? (
        <div role="alert" className="text-center text-error">
          <Text id={errorId} color="inherit">
            {error}
          </Text>
        </div>
      ) : null}
      <KeypadGrid cells={cells} onPress={press} isDisabled={isDisabled} />
    </fieldset>
  );
}
