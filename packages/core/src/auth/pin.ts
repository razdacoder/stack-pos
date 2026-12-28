import { z } from 'zod';

/** Every till PIN has exactly this many digits (spec 0009). */
export const PIN_LENGTH = 6;

/** Six equal digits, or a straight run up or down such as 123456. */
export function isWeakPin(pin: string): boolean {
  const digits = pin.split('').map(Number);
  const steps = digits.slice(1).map((digit, index) => digit - (digits[index] ?? 0));
  const [first] = steps;
  return first !== undefined && Math.abs(first) <= 1 && steps.every((step) => step === first);
}

/** A new till PIN. */
export const newPinSchema = z
  .string()
  .regex(/^[0-9]{6}$/, `Use ${PIN_LENGTH} digits`)
  .refine((pin) => !isWeakPin(pin), 'This PIN is too easy to guess');
