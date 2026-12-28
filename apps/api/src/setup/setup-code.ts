import { createHash, timingSafeEqual } from 'node:crypto';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Compares through a hash, so the time taken says nothing about how much of a guess was right. */
export const sameCode = (given: string, expected: string) => timingSafeEqual(digest(given), digest(expected));
