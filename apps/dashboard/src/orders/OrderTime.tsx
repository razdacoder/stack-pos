import { useBranding } from '@stackpos/ui';

/** When it happened, on the clock of the branch it happened in (spec 0009). */
export function OrderTime({ at, timezone, hasSeconds }: { at: string; timezone: string; hasSeconds?: boolean }) {
  const { locale } = useBranding();
  const text = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: hasSeconds ? 'medium' : 'short',
    timeZone: timezone,
  }).format(new Date(at));
  return (
    // Node and the browser may space the same time differently.
    <time dateTime={at} suppressHydrationWarning className="tabular-nums">
      {text}
    </time>
  );
}
