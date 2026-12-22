/** What every hook payload carries, so scope and branch checks need no lookup (spec 0004). */
export interface HookPayload {
  /** The branch the action happens in. */
  branchId: string;
  /** The module that owns the order (or other aggregate) the action is about. */
  module: string;
}

/** `own` (default): only fire for payloads whose `module` is the registering module. `all`: always. */
export type HookScope = 'own' | 'all';

/** A named point where modules may block an action. Guards are pure and synchronous. */
export interface GuardPoint<P extends HookPayload = HookPayload> {
  readonly kind: 'guard';
  readonly name: string;
  /** Type only marker; never set at runtime. */
  readonly payloadType?: P;
}

/** A named point where the server tells modules something happened (after commit). */
export interface EventPoint<P extends HookPayload = HookPayload> {
  readonly kind: 'event';
  readonly name: string;
  /** Type only marker; never set at runtime. */
  readonly payloadType?: P;
}

/** Declares a guard point. Only core declares points; modules subscribe. */
export function defineGuardPoint<P extends HookPayload>(name: string): GuardPoint<P> {
  return Object.freeze({ kind: 'guard', name });
}

/** Declares an event point. Only core declares points; modules subscribe. */
export function defineEventPoint<P extends HookPayload>(name: string): EventPoint<P> {
  return Object.freeze({ kind: 'event', name });
}

/** A guard's verdict. `reason` is a lowercase snake_case code; `message` is for people. */
export type GuardResult = { ok: true } | { ok: false; reason: string; message: string };

/** What a guard may read besides its payload. */
export interface GuardContext {
  /** The module's effective settings for `payload.branchId`. */
  settings: Record<string, unknown>;
}

/** A module's subscription to a guard point. */
export interface GuardRegistration<P extends HookPayload = HookPayload> {
  readonly point: GuardPoint<P>;
  /** Unique within the module; used in block reports and logs. */
  readonly name: string;
  readonly scope: HookScope;
  check(payload: P, context: GuardContext): GuardResult;
}

/** Subscribes a pure guard to a core guard point. */
export function guard<P extends HookPayload>(
  point: GuardPoint<P>,
  name: string,
  check: (payload: P, context: GuardContext) => GuardResult,
  scope: HookScope = 'own',
): GuardRegistration<P> {
  return Object.freeze({ point, name, scope, check });
}

/** One guard that said no (or threw). */
export interface GuardBlock {
  module: string;
  guard: string;
  reason: string;
  message: string;
}

/** The combined verdict of every guard on a point. */
export type GuardOutcome = { ok: true } | { ok: false; blocks: GuardBlock[] };

/** Does a hook registered by `moduleKey` with `scope` fire for this payload? */
export function hookApplies(moduleKey: string, scope: HookScope, payload: HookPayload): boolean {
  return scope === 'all' || payload.module === moduleKey;
}
