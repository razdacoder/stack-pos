// Scripted key bursts for the scanner stories. Each key is a real `keydown` dispatched at the focused
// element with a `timeStamp` set from the script, so a story controls the rhythm exactly however long
// rendering takes. What a browser would do next is then copied: a printable key that was not stopped
// is typed into the focused field, and an Enter that was not stopped submits its form.

function focusedField(): HTMLInputElement | null {
  return document.activeElement instanceof HTMLInputElement ? document.activeElement : null;
}

function typeInto(field: HTMLInputElement, character: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, field.value + character);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Sends `text` and then a terminator, one key every `gapMs` script milliseconds from `startMs`. */
export function scriptBurst(text: string, gapMs: number, { terminator = 'Enter', startMs = 10_000 } = {}): void {
  const keys = [...Array.from(text), terminator];
  keys.forEach((key, index) => {
    const target = document.activeElement ?? document.body;
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    Object.defineProperty(event, 'timeStamp', { value: startMs + index * gapMs });
    target.dispatchEvent(event);
    if (event.defaultPrevented) return;
    const field = focusedField();
    if (key.length === 1 && field) typeInto(field, key);
    if (key === 'Enter' && field?.form) field.form.requestSubmit();
  });
}
