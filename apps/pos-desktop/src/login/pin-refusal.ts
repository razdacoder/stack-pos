import { pinLockedDetailsSchema, pinWrongDetailsSchema } from '@stackpos/core';
import { commandMessage } from '../lib/command-messages.js';
import { toCommandError } from '../lib/commands.js';

const MINUTE_MS = 60_000;

/** Why a PIN was refused, for the screen. */
export interface PinRefusal {
  readonly message: string;
  /** No try is taken before this moment, in milliseconds. */
  readonly lockedUntil?: number;
  /** The person can't log in here at all any more. */
  readonly gone?: true;
}

/** Puts a failed `log_in` into words. */
export function pinRefusal(reason: unknown, locale: string): PinRefusal {
  const { code, details } = toCommandError(reason).body;
  if (code === 'pin_wrong') {
    const left = pinWrongDetailsSchema.safeParse(details);
    if (!left.success) return { message: 'That PIN is not right.' };
    const { triesLeft } = left.data;
    return { message: `That PIN is not right. ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left.` };
  }
  if (code === 'pin_locked') {
    const wait = pinLockedDetailsSchema.safeParse(details);
    if (!wait.success) return { message: 'Too many wrong PINs. Wait before trying again.' };
    const lockedUntil = Date.parse(wait.data.until);
    // Rounded up, so nobody is told a time that is still too early.
    const shown = new Date(Math.ceil(lockedUntil / MINUTE_MS) * MINUTE_MS);
    const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(shown);
    return { message: `Too many wrong PINs. Try again at ${time}.`, lockedUntil };
  }
  return { message: commandMessage(reason), ...(code === 'staff_unavailable' ? { gone: true } : {}) };
}
