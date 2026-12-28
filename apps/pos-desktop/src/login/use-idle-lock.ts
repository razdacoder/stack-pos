import { useEffect } from 'react';

/** The till locks itself after this long without a touch, click or key (spec 0009, AC-16). */
export const IDLE_LOCK_MS = 5 * 60_000;
const CHECK_EVERY_MS = 1_000;
const INPUTS = ['pointerdown', 'touchstart', 'keydown'] as const;

/**
 * Calls `lock` after five minutes without input while `active`. It compares clock times instead of counting, so a
 * computer that wakes from sleep locks at once, before the touch that woke it does anything.
 */
export function useIdleLock(active: boolean, lock: () => void): void {
  useEffect(() => {
    if (!active) return undefined;
    let last = Date.now();
    const idle = () => Date.now() - last >= IDLE_LOCK_MS;
    const onInput = (event: Event) => {
      if (idle()) {
        event.stopPropagation();
        event.preventDefault();
        lock();
      } else {
        last = Date.now();
      }
    };
    const timer = setInterval(() => {
      if (idle()) lock();
      // The clock was moved back: count from now, or the till would stay open for too long.
      else if (Date.now() < last) last = Date.now();
    }, CHECK_EVERY_MS);
    for (const input of INPUTS) window.addEventListener(input, onInput, { capture: true, passive: false });
    return () => {
      clearInterval(timer);
      for (const input of INPUTS) window.removeEventListener(input, onInput, { capture: true });
    };
  }, [active, lock]);
}
