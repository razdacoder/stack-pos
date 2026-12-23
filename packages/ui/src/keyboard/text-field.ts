const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'range', 'color', 'image']);

/** True for a field that takes typed text, where keys belong to the field rather than to a shortcut. */
export function isTextField(target: EventTarget | null): target is HTMLElement {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

/**
 * Whether the build is a development one. Written as `import.meta.env.DEV` so Vite replaces it in each
 * app's build (and Vitest sets it); where nothing defines it, it counts as development.
 */
export function isDevelopment(): boolean {
  // oxlint-disable-next-line typescript/no-unnecessary-condition -- undefined outside Vite
  return import.meta.env?.DEV ?? true;
}
