import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, waitFor } from 'storybook/test';
import { Button, FileInput, Selector, Text, TextInput } from '../../index.js';

// Spec 0005 AC-3 and AC-4 in a real browser: control sizes per density, measured, not read from tokens;
// display type against touch; and Figtree loaded from the bundle.

function Controls() {
  const [name, setName] = useState('');
  const [size, setSize] = useState<string | undefined>('m');
  const [file, setFile] = useState<File | File[] | null>(null);
  return (
    <div style={{ display: 'grid', gap: 12, maxWidth: 360 }}>
      <Text as="p" data-testid="body-text">
        Body text
      </Text>
      <Button label="Charge" variant="primary" />
      <Button label="Hold" variant="secondary" size="sm" />
      <TextInput label="Customer" value={name} onChange={setName} />
      <Selector
        label="Size"
        value={size}
        onChange={setSize}
        options={[
          { value: 's', label: 'Small' },
          { value: 'm', label: 'Medium' },
        ]}
      />
      <FileInput label="Receipt logo" value={file} onChange={setFile} />
    </div>
  );
}

const meta = { component: Controls } satisfies Meta<typeof Controls>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The hit box of a control: its pressable container when it has one (an input's field), else itself. */
const HIT_BOX = '[data-pressable-container], [data-astryx-pressable]';

/** Every interactive target's hit box, once each, so a test can measure it. */
function targets(root: HTMLElement): HTMLElement[] {
  const boxes = [...root.querySelectorAll<HTMLElement>('button, input:not([type="file"]), [role="combobox"]')]
    .filter((element) => element.getAttribute('aria-hidden') !== 'true')
    .map((element) => element.closest<HTMLElement>(HIT_BOX) ?? element)
    .filter((box) => box.getClientRects().length > 0);
  return [...new Set(boxes)];
}

const label = (box: HTMLElement) => box.getAttribute('aria-label') ?? box.textContent ?? box.tagName;

const bodySize = (root: HTMLElement) => {
  const text = root.querySelector('[data-testid="body-text"]');
  return text ? Number.parseFloat(getComputedStyle(text).fontSize) : 0;
};

export const Compact: Story = {
  globals: { density: 'compact' },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('button', { name: 'Charge' }).getBoundingClientRect().height).toBe(36);
  },
};

/** The till: every interactive target at least 48 by 48px, even a small button. */
export const Touch: Story = {
  globals: { density: 'touch' },
  play: async ({ canvasElement }) => {
    const found = targets(canvasElement);
    await expect(found.length).toBeGreaterThanOrEqual(4);
    for (const element of found) {
      const box = element.getBoundingClientRect();
      await expect({ target: label(element), ok: box.height >= 48 && box.width >= 48 }).toEqual({
        target: label(element),
        ok: true,
      });
    }
    // The field's whole box is the target: pressing its padding focuses the input.
    const input = canvasElement.querySelector<HTMLInputElement>('input[type="text"]');
    const field = input?.closest<HTMLElement>(HIT_BOX);
    await expect(field).toBeTruthy();
    await expect(canvasElement.ownerDocument.activeElement).not.toBe(input);
    field?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    field?.click();
    await waitFor(() => expect(canvasElement.ownerDocument.activeElement).toBe(input));
    await expect(bodySize(canvasElement)).toBe(16);
  },
};

/** The kitchen screen: type 1.5 times touch. */
export const Display: Story = {
  globals: { density: 'display', mode: 'contrast' },
  play: async ({ canvasElement }) => {
    await expect(bodySize(canvasElement)).toBe(24);
    const found = targets(canvasElement);
    await expect(found.length).toBeGreaterThanOrEqual(4);
    for (const element of found) {
      await expect({ target: label(element), ok: element.getBoundingClientRect().height >= 56 }).toEqual({
        target: label(element),
        ok: true,
      });
    }
  },
};

/** Every `@font-face` source the page's stylesheets declare, resolved to absolute URLs. */
function fontFaceSources(document: Document): string[] {
  const sources: string[] = [];
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSFontFaceRule) {
        for (const match of rule.style.getPropertyValue('src').matchAll(/url\(["']?([^"')]+)["']?\)/g)) {
          if (match[1]) sources.push(new URL(match[1], rule.parentStyleSheet?.href ?? document.baseURI).href);
        }
      } else if ('cssRules' in rule && rule.cssRules instanceof CSSRuleList) {
        visit(rule.cssRules);
      }
    }
  };
  for (const sheet of document.styleSheets) visit(sheet.cssRules);
  return sources;
}

/**
 * Figtree comes from the bundle (AC-4): it loads, and every font the stylesheets declare is served by
 * this origin. Reads the stylesheets rather than resource timing, whose buffer can fill on a cold run.
 */
export const FigtreeBundled: Story = {
  play: async ({ canvasElement }) => {
    const document = canvasElement.ownerDocument;
    await document.fonts.ready;
    await waitFor(() => expect(document.fonts.check('16px "Figtree Variable"')).toBe(true));
    const sources = fontFaceSources(document);
    await expect(sources.some((source) => /figtree/i.test(source))).toBe(true);
    for (const source of sources) await expect(new URL(source).origin).toBe(location.origin);
  },
};
