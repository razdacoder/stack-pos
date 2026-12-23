import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Delete } from 'lucide-react';
import type { ReactNode } from 'react';
import type { KeypadKey } from './physical-keys.js';

/** One key on a keypad grid. */
export interface KeypadCell {
  key: KeypadKey;
  /** The visible text and accessible name; for the backspace key, which shows an icon, the name only. */
  text: string;
  variant?: 'primary' | 'secondary';
  /** Columns the key spans (the confirm key spans two). */
  span?: 1 | 2 | 3;
}

/**
 * The shared key grid of `PinPad` and `TillKeypad`: three columns of large keys, sized by the density
 * (the `lg` control size, so 56px on the till). Every key is a real button in reading order, so Tab,
 * Enter and Space work as everywhere else, and the backspace key is an icon with a spoken name.
 */
export function KeypadGrid({
  cells,
  onPress,
  isDisabled = false,
  children,
}: {
  cells: KeypadCell[];
  onPress: (key: KeypadKey) => void;
  isDisabled?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="grid grid-cols-3 gap-2" data-stackpos-keypad="">
      {cells.map((cell) => {
        const span = cell.span === 2 ? 'col-span-2' : cell.span === 3 ? 'col-span-3' : undefined;
        return (
          <div key={`${cell.key.kind}-${cell.text}`} className={span}>
            {cell.key.kind === 'backspace' ? (
              <IconButton
                label={cell.text}
                icon={<Icon icon={Delete} />}
                size="lg"
                width="100%"
                isDisabled={isDisabled}
                onClick={() => onPress(cell.key)}
              />
            ) : (
              <Button
                label={cell.text}
                variant={cell.variant ?? 'secondary'}
                size="lg"
                width="100%"
                isDisabled={isDisabled}
                onClick={() => onPress(cell.key)}
              />
            )}
          </div>
        );
      })}
      {children}
    </div>
  );
}

/** The digit keys 1 to 9, in phone and till order (1 2 3 on top). */
export const DIGIT_CELLS: KeypadCell[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => ({
  key: { kind: 'digit', digit },
  text: digit,
}));
