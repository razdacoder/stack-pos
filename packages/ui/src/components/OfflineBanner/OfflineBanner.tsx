import { Banner } from '@astryxdesign/core/Banner';
import { useBranding } from '../../branding/BrandingProvider.js';

/** What the till's sync state is when it is not plainly online (feature 9 feeds the real values). */
export type OfflineState = { state: 'offline'; pending: number } | { state: 'update_required' };

export interface OfflineBannerMessages {
  /** The offline line for a count of sales waiting, in the given locale. */
  offline: (pending: number, locale: string) => string;
  /** The line when the server needs a newer till (an HTTP 426); selling goes on offline. */
  updateRequired: string;
}

export type OfflineBannerProps = OfflineState & {
  /** Replaces the English defaults, for translation. */
  messages?: Partial<OfflineBannerMessages>;
};

const DEFAULT_MESSAGES: OfflineBannerMessages = {
  offline: (pending, locale) => {
    const count = new Intl.NumberFormat(locale).format(pending);
    const noun = new Intl.PluralRules('en').select(pending) === 'one' ? 'sale' : 'sales';
    return `Offline, ${count} ${noun} waiting to sync`;
  },
  updateRequired: 'Update required, still selling offline',
};

/**
 * Tells the cashier the till is offline, and how many sales wait to sync, or that the server needs a
 * newer till while selling carries on offline (spec 0005, AC-10; spec 0001's 426 rule). It is an `output`
 * (a polite live region), so a change of state is announced without moving focus.
 */
export function OfflineBanner({ messages, ...sync }: OfflineBannerProps) {
  const { locale } = useBranding();
  const text = { ...DEFAULT_MESSAGES, ...messages };
  const offline = sync.state === 'offline';
  return (
    <output className="block" data-stackpos-sync={sync.state}>
      <Banner
        status={offline ? 'warning' : 'error'}
        title={offline ? text.offline(sync.pending, locale) : text.updateRequired}
        container="section"
        collapsible={false}
      />
    </output>
  );
}
