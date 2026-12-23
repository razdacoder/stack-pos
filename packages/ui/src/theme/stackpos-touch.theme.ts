import { defineTheme } from '@astryxdesign/core/theme';
import { fontSizeTokens, TOUCH_FACTOR } from './density.ts';
import { stackposTheme } from './stackpos.theme.ts';

/** `touch` density, the till: every interactive target at least 48 by 48px, 16px body text (AC-3). */
export const stackposTouchTheme = defineTheme({
  name: 'stackpos-touch',
  extends: stackposTheme,
  // The app chose this density: the base theme's small touch screen type change is put back, so the
  // sizes hold whatever the screen reports.
  adaptations: {
    rules: [{ when: { width: { below: 'lg' }, pointer: 'coarse' }, value: { tokens: fontSizeTokens(TOUCH_FACTOR) } }],
  },
  tokens: {
    ...fontSizeTokens(TOUCH_FACTOR),
    '--size-element-sm': '48px',
    '--size-element-md': '52px',
    '--size-element-lg': '56px',
  },
  // Checkboxes and switches draw a 24px control, so their rows get room for a 48px target; the
  // hidden input that takes the press grows into that room in touch-targets.css (AC-3).
  components: {
    'checkbox-input': { base: { paddingBlock: '12px' } },
    'switch-field': { base: { paddingBlock: '12px' } },
  },
});
