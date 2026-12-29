// Branch details over REST (spec 0010): what a receipt says about the place it was sold.
import { z } from 'zod';
import { nameSchema, optionalText } from '../setup/schemas.js';
import { rowVersionSchema } from '../values/row-version.js';

export const MAX_FOOTER_LENGTH = 300;
export const MAX_FOOTER_LINES = 6;

/** A footer as it is stored: line ends as `\n`, no spaces at the end of a line, and `''` when nothing is left. */
export function tidyFooter(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(/[^\S\n]+$/gm, '');
  return lines.trim() === '' ? '' : lines;
}

/** How much of the footer's room a text uses, counted the way the server does. */
export function footerSize(text: string): { characters: number; lines: number } {
  const tidy = tidyFooter(text);
  return { characters: tidy.length, lines: tidy === '' ? 0 : tidy.split('\n').length };
}

const receiptFooterSchema = z
  .string()
  .transform(tidyFooter)
  .refine((text) => footerSize(text).characters <= MAX_FOOTER_LENGTH, `Use at most ${MAX_FOOTER_LENGTH} characters`)
  .refine((text) => footerSize(text).lines <= MAX_FOOTER_LINES, `Use at most ${MAX_FOOTER_LINES} lines`)
  .optional()
  .transform((text) => (text ? text : undefined));

export const branchDetailsSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  address: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  receiptFooter: z.string().nullable(),
  /** Changes with every save. A save sends the version it started from. */
  version: z.string(),
});
export type BranchDetails = z.infer<typeof branchDetailsSchema>;

/** `GET /api/v1/branches/details`: live branches by name. */
export const branchDetailsResponseSchema = z.object({ branches: z.array(branchDetailsSchema) });
export type BranchDetailsResponse = z.infer<typeof branchDetailsResponseSchema>;

/** `PUT /api/v1/branches/:id`: the whole form. A part left out or empty is cleared. */
export const branchUpdateSchema = z.object({
  version: rowVersionSchema,
  name: nameSchema(),
  address: optionalText(300),
  phoneNumber: optionalText(30),
  receiptFooter: receiptFooterSchema,
});
export type BranchUpdate = z.infer<typeof branchUpdateSchema>;

export const branchErrorCodes = {
  branchMissing: 'branch_missing',
  branchChanged: 'branch_changed',
  validationFailed: 'validation_failed',
} as const;
