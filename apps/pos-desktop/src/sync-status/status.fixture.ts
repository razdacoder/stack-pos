import { branchIdSchema, syncStatusSchema, tillIdSchema, timestampSchema, type SyncStatus } from '@stackpos/core';
import type { SyncSource } from './SyncStatusProvider.js';

export const TILL: NonNullable<SyncStatus['till']> = {
  tillId: tillIdSchema.parse('019b5000-0000-7000-8000-000000000001'),
  code: 'T01',
  name: 'Front counter',
  branchId: branchIdSchema.parse('019b5000-0000-7000-8000-000000000002'),
  serverUrl: 'https://shop.example.com/',
  pairedAt: timestampSchema.parse('2026-12-20T09:00:00.000Z'),
};

type Counts = 'unsentSales' | 'stuckSales' | 'lostUnsentSales';
/** Counts as plain numbers: the schema brands them. */
type StatusChange = Partial<Omit<SyncStatus, Counts> & Record<Counts, number>>;

/** A paired till that is online with nothing waiting, with some of it changed. For tests only. */
export function status(change: StatusChange = {}): SyncStatus {
  const full = {
    state: 'active',
    till: TILL,
    online: true,
    ready: true,
    unsentSales: 0,
    stuckSales: 0,
    appVersion: '0.1.0',
    os: 'linux',
    ...change,
  };
  // Drops the fields a test set to undefined, as the real answer would.
  return syncStatusSchema.parse(JSON.parse(JSON.stringify(full)));
}

/** A sync source the test steers. `now` is what the till core would answer. */
export class FakeSync implements SyncSource {
  readonly calls: unknown[][] = [];
  failure: Error | null = null;
  private onChange: (() => void) | undefined;

  constructor(
    public now: SyncStatus,
    /** What each command leaves the till in. */
    private readonly after: Partial<Record<'pair' | 'syncNow' | 'setServerAddress' | 'resetStore', SyncStatus>> = {},
  ) {}

  load = () => Promise.resolve(this.now);
  subscribe = (onChange: () => void) => {
    this.onChange = onChange;
    return () => {
      this.onChange = undefined;
    };
  };
  changed(next: SyncStatus) {
    this.now = next;
    this.onChange?.();
  }

  pair = (serverUrl: string, code: string) => this.run('pair', serverUrl, code);
  syncNow = () => this.run('syncNow');
  setServerAddress = (serverUrl: string) => this.run('setServerAddress', serverUrl);
  resetStore = () => this.run('resetStore');

  private run(name: 'pair' | 'syncNow' | 'setServerAddress' | 'resetStore', ...args: unknown[]) {
    this.calls.push([name, ...args]);
    if (this.failure) return Promise.reject(this.failure);
    this.now = this.after[name] ?? this.now;
    return Promise.resolve(this.now);
  }
}
