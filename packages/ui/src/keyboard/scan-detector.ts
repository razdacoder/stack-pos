/** How a barcode scanner is told apart from a person typing (spec 0005, AC-9). */
export interface ScanRules {
  /** The fewest printable characters a scan has. Default 6. */
  minLength: number;
  /** The longest gap between two keys of a scan, in milliseconds. Default 30. */
  maxGapMs: number;
  /** The keys that end a scan. Default `['Enter']`; add `'Tab'` for scanners set up that way. */
  terminators: readonly string[];
}

export const DEFAULT_SCAN_RULES: ScanRules = { minLength: 6, maxGapMs: 30, terminators: ['Enter'] };

/** What one key press means to the detector. */
export type ScanStep =
  /** The first printable key of a possible burst: take the snapshot of the focused field now. */
  | { kind: 'burst_started' }
  /** Part of a burst, or a key that is not part of one. Let it through. */
  | { kind: 'pass' }
  /** A terminator that ends a fast enough, long enough burst: this is a scan. */
  | { kind: 'scan'; code: string };

/**
 * Watches key presses and their times and spots scanner bursts: at least `minLength` printable
 * characters, each within `maxGapMs` of the one before, ended by a terminator that is itself within
 * `maxGapMs`. A slower key starts a new burst, so human typing never forms one. Pure: the caller
 * passes each key with its time, so tests script any rhythm.
 */
export class ScanDetector {
  private buffer = '';
  private last = Number.NEGATIVE_INFINITY;

  constructor(private readonly rules: ScanRules) {}

  /** Feeds one key press (`KeyboardEvent.key`) at a time in milliseconds. */
  feed(key: string, time: number): ScanStep {
    const inTime = time - this.last <= this.rules.maxGapMs;
    if (this.rules.terminators.includes(key)) {
      const code = this.buffer;
      const isScan = inTime && code.length >= this.rules.minLength;
      this.reset();
      return isScan ? { kind: 'scan', code } : { kind: 'pass' };
    }
    // Only single printable characters count; Shift and other named keys neither count nor break a burst.
    if (key.length !== 1) return { kind: 'pass' };
    this.last = time;
    if (inTime && this.buffer !== '') {
      this.buffer += key;
      return { kind: 'pass' };
    }
    this.buffer = key;
    return { kind: 'burst_started' };
  }

  /** Forgets any burst in progress (focus moved, composition started). */
  reset(): void {
    this.buffer = '';
    this.last = Number.NEGATIVE_INFINITY;
  }
}
