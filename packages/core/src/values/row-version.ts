import { z } from 'zod';

/** The version a form was opened with: a Postgres transaction ID, as text. A save sends it back. */
export const rowVersionSchema = z.string().regex(/^[0-9]{1,20}$/);
