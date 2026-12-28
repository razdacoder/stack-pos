import { HttpStatus } from '@nestjs/common';
import type { z } from 'zod';
import { ApiError } from '../errors/api-error.js';

/** Where the next page starts, as opaque text. */
export const encodeCursor = (position: readonly unknown[]): string =>
  Buffer.from(JSON.stringify(position)).toString('base64url');

/** Reads a cursor back, or answers 400: a cursor is only ever one this API made. */
export function decodeCursor<T extends z.ZodType>(cursor: string, position: T): z.infer<T> {
  try {
    return position.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw new ApiError(
      HttpStatus.BAD_REQUEST,
      'cursor_invalid',
      'This page no longer exists. Start from the first one',
    );
  }
}
