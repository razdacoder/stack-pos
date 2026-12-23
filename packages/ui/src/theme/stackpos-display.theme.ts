import { defineTheme } from '@astryxdesign/core/theme';
import { DISPLAY_FACTOR, fontSizeTokens } from './density.ts';
import { stackposTouchTheme } from './stackpos-touch.theme.ts';

/** `display` density, the kitchen screen (feature 30): type 1.5 times `touch`, read from across a room. */
export const stackposDisplayTheme = defineTheme({
  name: 'stackpos-display',
  extends: stackposTouchTheme,
  // The app chose this density: the base theme's small touch screen type change is put back, so the
  // sizes hold whatever the screen reports.
  adaptations: {
    rules: [{ when: { width: { below: 'lg' }, pointer: 'coarse' }, value: { tokens: fontSizeTokens(DISPLAY_FACTOR) } }],
  },
  tokens: {
    ...fontSizeTokens(DISPLAY_FACTOR),
    '--size-element-sm': '56px',
    '--size-element-md': '64px',
    '--size-element-lg': '72px',
  },
});
