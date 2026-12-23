// covers: spec 0005 AC-7 (keypads take the top row and the numeric keypad).
import { describe, expect, it } from 'vitest';
import { keypadKeyFrom } from './physical-keys.js';

const key = (key: string, code = '', shiftKey = false) => keypadKeyFrom({ key, code, shiftKey });

describe('keypadKeyFrom', () => {
  it('reads top row digits and the numeric keypad with Num Lock on or off', () => {
    expect(key('7', 'Digit7')).toEqual({ kind: 'digit', digit: '7' });
    expect(key('7', 'Numpad7')).toEqual({ kind: 'digit', digit: '7' });
    expect(key('Home', 'Numpad7')).toEqual({ kind: 'digit', digit: '7' });
  });

  it('leaves shifted top row keys alone', () => {
    expect(key('&', 'Digit7', true)).toBeNull();
  });

  it('reads the decimal point, Backspace, Delete and Enter', () => {
    expect(key('.', 'Period')).toEqual({ kind: 'decimal' });
    expect(key(',', 'Comma')).toEqual({ kind: 'decimal' });
    expect(key('Delete', 'NumpadDecimal')).toEqual({ kind: 'decimal' });
    expect(key('Backspace', 'Backspace')).toEqual({ kind: 'backspace' });
    expect(key('Delete', 'Delete')).toEqual({ kind: 'clear' });
    expect(key('Enter', 'NumpadEnter')).toEqual({ kind: 'confirm' });
    expect(key('a', 'KeyA')).toBeNull();
  });
});
