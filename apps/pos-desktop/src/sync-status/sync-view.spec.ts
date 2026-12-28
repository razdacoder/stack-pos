// covers: spec 0008 AC-25 (what the status bar says, and when a warning grows stronger).
import { timestampSchema } from '@stackpos/core';
import { describe, expect, it } from 'vitest';
import { describeSpan, formatMoment, syncView } from './sync-view.js';
import { status } from './status.fixture.js';

const NOW = Date.parse('2026-12-24T12:00:00.000Z');
const HOUR = 3_600_000;
const ago = (ms: number) => timestampSchema.parse(new Date(NOW - ms).toISOString());
const view = (change: Parameters<typeof status>[0]) => syncView(status(change), NOW, 'en');
const keys = (change: Parameters<typeof status>[0]) => view(change).notices.map((notice) => notice.key);

describe('syncView', () => {
  it('says online and all sent when there is nothing to do', () => {
    expect(view({})).toEqual({
      connection: { status: 'success', label: 'Online' },
      unsent: { status: 'success', label: 'All sales sent' },
      notices: [],
    });
  });

  it('counts unsent sales, calmly online and as a warning offline', () => {
    const one = { unsentSales: 1, oldestUnsentAt: ago(HOUR) };
    expect(view(one).unsent).toEqual({ status: 'info', label: '1 sale not sent' });
    expect(view({ ...one, unsentSales: 1204, online: false }).unsent).toEqual({
      status: 'warning',
      label: '1,204 sales not sent',
    });
    expect(view({ online: false }).connection).toEqual({ status: 'warning', label: 'Offline' });
  });

  it('grows stronger only once a sale has waited more than 24 hours', () => {
    expect(keys({ unsentSales: 2, oldestUnsentAt: ago(24 * HOUR) })).toEqual([]);
    const stale = view({ unsentSales: 2, oldestUnsentAt: ago(25 * HOUR), online: false });
    expect(stale.unsent.status).toBe('danger');
    expect(stale.notices).toMatchObject([
      { key: 'stale', status: 'error', title: 'Sales have waited 25 hours to be sent' },
    ]);
  });

  it('shows a clock more than 5 minutes off, either way', () => {
    expect(keys({ clockDriftMs: 5 * 60_000 })).toEqual([]);
    expect(keys({ clockDriftMs: -5 * 60_000 })).toEqual([]);
    expect(view({ clockDriftMs: 6 * 60_000 }).notices[0]?.title).toBe("This till's clock is 6 minutes ahead");
    expect(view({ clockDriftMs: -3 * HOUR }).notices[0]?.title).toBe("This till's clock is 3 hours behind");
  });

  it('names each reason sync is held back, and ignores one a newer core may add', () => {
    expect(keys({ block: 'upgrade_required' })).toEqual(['upgrade_required']);
    expect(keys({ block: 'server_behind' })).toEqual(['server_behind']);
    expect(keys({ block: 'till_unknown' })).toEqual(['till_unknown']);
    expect(keys({ block: 'something_new' as never })).toEqual([]);
  });

  it('says when the server could not read a sale', () => {
    const stuck = view({ unsentSales: 1, stuckSales: 1, oldestUnsentAt: ago(HOUR) });
    expect(stuck.unsent.status).toBe('danger');
    expect(stuck.notices.map((notice) => notice.title)).toEqual(['The server could not read 1 sale']);
  });
});

it('describes a span in its largest useful unit', () => {
  expect(describeSpan(60_000, 'en')).toBe('1 minute');
  expect(describeSpan(47 * HOUR, 'en')).toBe('47 hours');
  expect(describeSpan(72 * HOUR, 'en')).toBe('3 days');
});

it('says Never for a sync that has not happened', () => {
  expect(formatMoment(undefined, 'en')).toBe('Never');
  expect(formatMoment('2026-12-24T12:00:00.000Z', 'en-GB')).toContain('2026');
});
