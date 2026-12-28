import {
  resolveModuleState,
  type ModuleDefinition,
  type ModuleState,
  type TillModuleState,
  type TillScreenProps,
} from '@stackpos/core';
import type { ComponentType } from 'react';

/** One module's till half, as the till registry lists it (spec 0004). */
export interface TillModuleEntry {
  /** Static: guards need it even before any screen is shown. */
  readonly definition: ModuleDefinition;
  /** Lazy: the module's selling screen, loaded only when the module is the business's main one (spec 0009). */
  readonly screens: () => Promise<{ default: ComponentType<TillScreenProps> }>;
}

/** What the till shows: the resolved state and the module keys on for this till. */
export interface AppliedModules {
  readonly state: ModuleState;
  /** Keys on for this till's branch (all loaded keys while the till is not paired), sorted. */
  readonly enabled: readonly string[];
}

/** Resolves the rows the till holds into the modules it shows. Pure. */
export function resolveTillModules(
  raw: TillModuleState,
  registry: Readonly<Record<string, TillModuleEntry>>,
  gate: (key: string) => boolean = () => true,
): AppliedModules {
  const definitions = Object.values(registry).map((entry) => entry.definition);
  const state = resolveModuleState({
    knownKeys: definitions.map((d) => d.key),
    primaryModule: raw.primaryModule ?? null,
    rows: raw.rows.map((row) => ({
      module: row.module,
      branchId: row.branchId ?? null,
      enabled: row.enabled,
      settings: row.settings,
    })),
    gate,
    definitions,
  });
  const branchId = raw.branchId;
  const enabled = branchId === undefined ? state.loaded : state.loaded.filter((k) => state.isEnabledFor(k, branchId));
  return { state, enabled };
}

/**
 * Holds the applied module set and applies a new one only at a safe point: when no order is
 * open on screen (spec 0004, AC-12). An open order is never cut off.
 */
export class ModuleHost {
  private applied: AppliedModules | null = null;
  private pending: AppliedModules | null = null;
  private orderOpen = false;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly registry: Readonly<Record<string, TillModuleEntry>>,
    private readonly gate: (key: string) => boolean = () => true,
  ) {}

  /** The modules on screen now, or null before the first state arrived. */
  current(): AppliedModules | null {
    return this.applied;
  }

  /** True while a new state waits for the open order to close. */
  hasPending(): boolean {
    return this.pending !== null;
  }

  /** A fresh `module_state` result: applied now, or held until the open order closes. */
  receive(raw: TillModuleState): void {
    const next = resolveTillModules(raw, this.registry, this.gate);
    if (this.orderOpen && this.applied !== null) {
      this.pending = next;
    } else {
      this.apply(next);
    }
  }

  /** The selling screen reports whether an order is open (spec 0009). */
  setOrderOpen(open: boolean): void {
    this.orderOpen = open;
    if (!open && this.pending !== null) {
      const next = this.pending;
      this.pending = null;
      this.apply(next);
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private apply(next: AppliedModules): void {
    this.applied = next;
    for (const listener of this.listeners) listener();
  }
}
