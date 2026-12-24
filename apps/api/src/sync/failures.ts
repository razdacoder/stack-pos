import type { EntityId } from '@stackpos/core';

/** An applier can't apply an event, and trying again now would not help: the event is parked with this code. */
export class EventRejected extends Error {
  override readonly name = 'EventRejected';
  constructor(
    readonly code: string,
    /** Shown to a manager and logged, so it never carries customer data. */
    message: string,
    /** The missing order this event needs; its arrival triggers a retry. */
    readonly waitsForId?: EntityId,
  ) {
    super(message);
  }
}

/** Why an event is parked. */
export interface ParkReason {
  readonly code: string;
  readonly message: string;
  readonly waitsForId?: EntityId | undefined;
}

/** What to do about an error thrown while applying (spec 0008, the failure table). */
export type Failure =
  /** The database is having a moment: park nothing, the till sends again. `again`: worth trying at once. */
  | { readonly kind: 'transient'; readonly again: boolean }
  | { readonly kind: 'park'; readonly reason: ParkReason; readonly unexpected: boolean };

interface DatabaseFault {
  readonly state: string;
  readonly constraint: string | undefined;
}

/** Socket level errors, and what `pg` says when a connection drops. */
const LOST_CONNECTION = /^(ECONN|EPIPE|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)/;
const LOST_CONNECTION_MESSAGE = /connection terminated|timeout exceeded when trying to connect|client has encountered/i;

/** The SQLSTATE and constraint of a database error, through Drizzle's wrapping. `08006` for a lost connection. */
function databaseFault(error: unknown): DatabaseFault | undefined {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    const code: unknown = Reflect.get(current, 'code');
    const constraint: unknown = Reflect.get(current, 'constraint');
    if (typeof code === 'string' && LOST_CONNECTION.test(code)) return { state: '08006', constraint: undefined };
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
      return { state: code, constraint: typeof constraint === 'string' ? constraint : undefined };
    }
    if (LOST_CONNECTION_MESSAGE.test(current.message)) return { state: '08006', constraint: undefined };
  }
  return undefined;
}

/** Sorts an error into "send again" or "park", and says why without quoting the row that caused it. */
export function classifyFailure(error: unknown): Failure {
  if (error instanceof EventRejected) {
    const { code, message, waitsForId } = error;
    return { kind: 'park', reason: { code, message, waitsForId }, unexpected: false };
  }
  const fault = databaseFault(error);
  if (fault) {
    const group = fault.state.slice(0, 2);
    if (group === '40') return { kind: 'transient', again: true };
    if (group === '08' || group === '53' || group === '57') return { kind: 'transient', again: false };
    if (group === '22' || group === '23' || fault.state === 'P0001') {
      const code = fault.constraint === 'orders_till_id_order_seq_key' ? 'order_number_taken' : 'constraint_violation';
      const message = `The database refused it (${fault.constraint ?? fault.state}).`;
      return { kind: 'park', reason: { code, message }, unexpected: false };
    }
  }
  return {
    kind: 'park',
    reason: { code: 'internal_error', message: 'The server failed while applying it.' },
    unexpected: true,
  };
}
