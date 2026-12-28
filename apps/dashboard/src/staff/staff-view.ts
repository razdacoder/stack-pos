import { staffErrorCodes } from '@stackpos/core';
import type { ApiRefusal } from '../server/answer';

const REFUSALS: Readonly<Record<string, string>> = {
  [staffErrorCodes.missing]: 'This person was archived by someone else. Reload the page.',
  [staffErrorCodes.branchUnknown]: 'One of these branches is closed. Reload the page and pick again.',
  [staffErrorCodes.ownerRequired]: 'The owner can’t be archived, or nobody could manage the shop.',
  permission_denied: 'Your role may not change staff.',
  unreachable: 'The server did not answer. Check your connection and try again.',
};

/** What to tell the person about a refused staff change. */
export const staffRefusal = ({ code, message }: ApiRefusal): string => REFUSALS[code] ?? message;
