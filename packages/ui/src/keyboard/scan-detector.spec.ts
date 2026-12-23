// covers: spec 0005 AC-9 (a scanner burst is told apart from a person typing).
import { describe, expect, it } from 'vitest';
import { DEFAULT_SCAN_RULES, ScanDetector, type ScanStep } from './scan-detector.js';

/** Feeds keys at a fixed gap and returns the last step. */
function run(keys: string[], gapMs: number, rules = DEFAULT_SCAN_RULES): ScanStep[] {
  const detector = new ScanDetector(rules);
  return keys.map((key, index) => detector.feed(key, 1000 + index * gapMs));
}

const code = Array.from('5901234123457');

describe('ScanDetector', () => {
  it('reads a fast burst ended by Enter as one scan', () => {
    const steps = run([...code, 'Enter'], 8);
    expect(steps[0]).toEqual({ kind: 'burst_started' });
    expect(steps.at(-1)).toEqual({ kind: 'scan', code: '5901234123457' });
  });

  it('lets human typing through', () => {
    expect(run([...code, 'Enter'], 90).at(-1)).toEqual({ kind: 'pass' });
  });

  it('needs the minimum length', () => {
    expect(run([...Array.from('12345'), 'Enter'], 5).at(-1)).toEqual({ kind: 'pass' });
    expect(run([...Array.from('123456'), 'Enter'], 5).at(-1)).toEqual({ kind: 'scan', code: '123456' });
  });

  it('starts over after a slow key, so a pause splits a burst', () => {
    const detector = new ScanDetector(DEFAULT_SCAN_RULES);
    detector.feed('9', 0);
    detector.feed('9', 200);
    let time = 200;
    for (const key of '123456') detector.feed(key, (time += 5));
    expect(detector.feed('Enter', time + 5)).toEqual({ kind: 'scan', code: '9123456' });
  });

  it('needs the terminator in time too', () => {
    const detector = new ScanDetector(DEFAULT_SCAN_RULES);
    let time = 0;
    for (const key of '123456') detector.feed(key, (time += 5));
    expect(detector.feed('Enter', time + 100)).toEqual({ kind: 'pass' });
  });

  it('skips Shift and other named keys without breaking the burst', () => {
    const detector = new ScanDetector(DEFAULT_SCAN_RULES);
    let time = 0;
    for (const key of ['A', 'Shift', 'B', 'C', 'Shift', 'D', 'E', 'F']) detector.feed(key, (time += 5));
    expect(detector.feed('Enter', time + 5)).toEqual({ kind: 'scan', code: 'ABCDEF' });
  });

  it('honours other terminators', () => {
    const rules = { ...DEFAULT_SCAN_RULES, terminators: ['Enter', 'Tab'] };
    expect(run([...code, 'Tab'], 5, rules).at(-1)).toEqual({ kind: 'scan', code: '5901234123457' });
    expect(run([...code, 'Tab'], 5).at(-1)).toEqual({ kind: 'pass' });
  });
});
