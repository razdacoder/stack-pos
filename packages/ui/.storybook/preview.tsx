import { brandingSchema, DEFAULT_BRANDING } from '@stackpos/core';
import type { Preview } from '@storybook/react-vite';
import '../src/styles.css';
import { StackposUiProvider } from '../src/providers/StackposUiProvider';
import { COLOR_MODES, DENSITIES, type ColorMode, type Density } from '../src/theme/modes';

function isColorMode(value: unknown): value is ColorMode {
  return COLOR_MODES.some((mode) => mode === value);
}

function isDensity(value: unknown): value is Density {
  return DENSITIES.some((density) => density === value);
}

const preview: Preview = {
  // Every story renders inside the real provider, in the color mode and density picked in the toolbar
  // (or pinned by the story through `globals`).
  globalTypes: {
    mode: {
      description: 'Color mode',
      toolbar: { title: 'Mode', icon: 'contrast', items: ['light', 'dark', 'contrast'], dynamicTitle: true },
    },
    density: {
      description: 'Density',
      toolbar: { title: 'Density', icon: 'component', items: [...DENSITIES], dynamicTitle: true },
    },
  },
  initialGlobals: { mode: 'light', density: 'compact' },
  decorators: [
    // A story may pass `parameters.branding` (a full Branding body) to render as a given business.
    (Story, { globals, parameters }) => {
      const branding = brandingSchema.safeParse(parameters.branding);
      return (
        <StackposUiProvider
          density={isDensity(globals.density) ? globals.density : 'compact'}
          mode={isColorMode(globals.mode) ? globals.mode : 'light'}
          branding={branding.success ? branding.data : DEFAULT_BRANDING}
        >
          {/* The page surface of the mode, so text is checked against what an app shows it on. */}
          <div
            style={{
              background: 'var(--color-background-body)',
              color: 'var(--color-text-primary)',
              padding: 16,
              minHeight: '100%',
            }}
          >
            <Story />
          </div>
        </StackposUiProvider>
      );
    },
  ],
  parameters: {
    // Any axe violation fails the story test, so it fails CI (AC-5, AC-13).
    a11y: {
      test: 'error',
      options: { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] } },
    },
  },
};

export default preview;
