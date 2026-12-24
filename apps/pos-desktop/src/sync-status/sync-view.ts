import type { SyncStatus } from '@stackpos/core';
import type { StatusRole } from '@stackpos/ui';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** A sale waiting longer than this makes the warning stronger (spec 0008, AC-25). */
export const STALE_AFTER_MS = 24 * HOUR_MS;
/** A clock further off than this is shown, whichever way it is off. */
export const CLOCK_WARNING_MS = 5 * MINUTE_MS;

export interface Chip {
  readonly status: StatusRole;
  readonly label: string;
}

export interface SyncNotice {
  readonly key: 'upgrade_required' | 'server_behind' | 'till_unknown' | 'stale' | 'stuck' | 'clock';
  readonly status: 'warning' | 'error';
  readonly title: string;
  readonly description: string;
}

/** What the status bar shows. */
export interface SyncView {
  readonly connection: Chip;
  readonly unsent: Chip;
  readonly notices: readonly SyncNotice[];
}

/** `1 sale`, `1,204 sales`. */
export function countSales(count: number, locale: string): string {
  return `${new Intl.NumberFormat(locale).format(count)} ${count === 1 ? 'sale' : 'sales'}`;
}

/** A length of time in its largest unit: `8 minutes`, `3 hours`, `2 days`. */
export function describeSpan(ms: number, locale: string): string {
  const minutes = Math.max(0, Math.floor(Math.abs(ms) / MINUTE_MS));
  const [value, unit] =
    minutes < 60
      ? [minutes, 'minute']
      : minutes < 48 * 60
        ? [Math.floor(minutes / 60), 'hour']
        : [Math.floor(minutes / (24 * 60)), 'day'];
  return `${new Intl.NumberFormat(locale).format(value)} ${value === 1 ? unit : `${unit}s`}`;
}

/** Has the oldest unsent sale waited over 24 hours? */
export function isStale(status: SyncStatus, now: number): boolean {
  return status.oldestUnsentAt !== undefined && now - Date.parse(status.oldestUnsentAt) > STALE_AFTER_MS;
}

const BLOCKS: Record<string, SyncNotice> = {
  upgrade_required: {
    key: 'upgrade_required',
    status: 'error',
    title: 'Update required',
    description: 'You can keep selling. Sales stay on this till until Stackpos Till is updated.',
  },
  server_behind: {
    key: 'server_behind',
    status: 'warning',
    title: 'The server needs an update',
    description: 'You can keep selling. Sales are sent once the server is updated.',
  },
  till_unknown: {
    key: 'till_unknown',
    status: 'error',
    title: 'Pair this till again',
    description: 'The server no longer knows this till. You can keep selling, and nothing here is lost.',
  },
};

function notices(status: SyncStatus, now: number, locale: string): SyncNotice[] {
  const found: SyncNotice[] = [];
  const block = status.block === undefined ? undefined : BLOCKS[status.block];
  if (block) found.push(block);
  if (isStale(status, now) && status.oldestUnsentAt !== undefined) {
    found.push({
      key: 'stale',
      status: 'error',
      title: `Sales have waited ${describeSpan(now - Date.parse(status.oldestUnsentAt), locale)} to be sent`,
      description: 'They are safe on this till, but nobody else can see them. Check the network, then tell a manager.',
    });
  }
  if (status.stuckSales > 0) {
    found.push({
      key: 'stuck',
      status: 'error',
      title: `The server could not read ${countSales(status.stuckSales, locale)}`,
      description: 'They stay on this till. Open the sync details and press Sync now, or update the app.',
    });
  }
  const drift = status.clockDriftMs ?? 0;
  if (Math.abs(drift) > CLOCK_WARNING_MS) {
    found.push({
      key: 'clock',
      status: 'warning',
      title: `This till's clock is ${describeSpan(drift, locale)} ${drift > 0 ? 'ahead' : 'behind'}`,
      description: "Set the computer's date and time, so sales get the right time.",
    });
  }
  return found;
}

function unsentChip(status: SyncStatus, now: number, locale: string): Chip {
  if (status.unsentSales === 0) return { status: 'success', label: 'All sales sent' };
  const label = `${countSales(status.unsentSales, locale)} not sent`;
  if (isStale(status, now) || status.stuckSales > 0) return { status: 'danger', label };
  return { status: status.online ? 'info' : 'warning', label };
}

/** Turns the till core's status into words and color roles. Pure: `now` is passed in. */
export function syncView(status: SyncStatus, now: number, locale: string): SyncView {
  return {
    connection: status.online ? { status: 'success', label: 'Online' } : { status: 'warning', label: 'Offline' },
    unsent: unsentChip(status, now, locale),
    notices: notices(status, now, locale),
  };
}

/** A moment in the shop's locale and this computer's time zone. */
export function formatMoment(at: string | undefined, locale: string): string {
  if (at === undefined) return 'Never';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(at));
}
