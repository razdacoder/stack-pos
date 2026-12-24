import { tillErrorCodes, type TillListState, type TillView } from '@stackpos/core';
import type { StatusRole } from '@stackpos/ui';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const CLOCK_WARNING_MS = 5 * MINUTE_MS;

/** A length of time in its largest unit: `8 minutes`, `3 hours`, `2 days`. */
export function describeSpan(ms: number): string {
  const minutes = Math.floor(Math.abs(ms) / MINUTE_MS);
  const [value, unit] =
    minutes < 60
      ? [minutes, 'minute']
      : minutes < 48 * 60
        ? [Math.floor(minutes / 60), 'hour']
        : [Math.floor(minutes / (24 * 60)), 'day'];
  return `${value} ${value === 1 ? unit : `${unit}s`}`;
}

/** `Just now`, `5 minutes ago`, or `Never`. */
export function describeAgo(at: string | null, now: number): string {
  if (at === null) return 'Never';
  const age = now - Date.parse(at);
  return age < MINUTE_MS ? 'Just now' : `${describeSpan(age)} ago`;
}

const STATES: Record<TillListState, { status: StatusRole; label: string }> = {
  waiting: { status: 'info', label: 'Waiting for its code' },
  code_expired: { status: 'warning', label: 'Code expired' },
  active: { status: 'success', label: 'Active' },
  revoked: { status: 'danger', label: 'Switched off' },
  upload_allowed: { status: 'warning', label: 'Final upload allowed' },
  replaced: { status: 'neutral', label: 'Replaced' },
};

export interface TillRowView {
  readonly state: { readonly status: StatusRole; readonly label: string };
  readonly stateNote: string | null;
  readonly unsent: string;
  /** How long the oldest unsent sale has waited, and whether that is over 24 hours. */
  readonly oldest: { readonly text: string; readonly isStale: boolean } | null;
  readonly device: string;
  readonly clock: { readonly text: string; readonly isOff: boolean } | null;
}

function stateNote(till: TillView, now: number): string | null {
  if (till.state === 'replaced') return till.replacedByCode === null ? null : `Now ${till.replacedByCode}`;
  if (till.state === 'upload_allowed' && till.recoveryUntil !== null) {
    return `${describeSpan(Date.parse(till.recoveryUntil) - now)} left`;
  }
  if (till.state === 'waiting' && till.codeExpiresAt !== null) {
    return `Code works for ${describeSpan(Date.parse(till.codeExpiresAt) - now)}`;
  }
  return null;
}

/** The words for one till's row (spec 0008, AC-26). Pure: `now` is passed in. */
export function tillRowView(till: TillView, now: number): TillRowView {
  const waited = till.oldestUnsentAt === null ? null : now - Date.parse(till.oldestUnsentAt);
  const drift = till.clockDriftMs;
  return {
    state: STATES[till.state],
    stateNote: stateNote(till, now),
    unsent: till.unsentCount === null ? 'Not known yet' : till.unsentCount === 0 ? 'None' : `${till.unsentCount}`,
    oldest: waited === null ? null : { text: `Oldest waited ${describeSpan(waited)}`, isStale: waited > DAY_MS },
    device: [till.appVersion && `Version ${till.appVersion}`, till.os].filter(Boolean).join(', ') || 'Not paired yet',
    clock:
      drift === null
        ? null
        : Math.abs(drift) < MINUTE_MS
          ? { text: 'Clock right', isOff: false }
          : {
              text: `Clock ${describeSpan(drift)} ${drift > 0 ? 'ahead' : 'behind'}`,
              isOff: Math.abs(drift) > CLOCK_WARNING_MS,
            },
  };
}

/** Which actions a till's state allows; the API refuses the others. */
export function tillActions(till: TillView) {
  const { state } = till;
  return {
    newCode: state === 'waiting' || state === 'code_expired',
    switchOff: state === 'waiting' || state === 'code_expired' || state === 'active',
    allowUpload: state === 'revoked',
    retryParked: till.parkedCount > 0,
  };
}

const REFUSALS: Readonly<Record<string, string>> = {
  [tillErrorCodes.branchUnknown]: 'That branch is closed or gone. Pick another one.',
  [tillErrorCodes.tillMissing]: 'That till is gone. Reload the page.',
  [tillErrorCodes.tillAlreadyPaired]: 'This till was just paired, so it needs no code.',
  [tillErrorCodes.tillRevoked]: 'This till was switched off. Add a new till for that computer instead.',
  [tillErrorCodes.tillNotRevoked]: 'Only a till that was switched off needs a final upload.',
  validation_failed: 'Give the till a name of up to 60 letters, and pick a branch.',
  unreachable: 'The server did not answer. Check your connection and try again.',
};

/** What to tell the owner when the API refuses. */
export function refusalText(failure: { code: string; message: string }): string {
  return REFUSALS[failure.code] ?? failure.message;
}
