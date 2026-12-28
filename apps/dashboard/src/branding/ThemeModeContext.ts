import type { ColorMode } from '@stackpos/ui';
import { createContext, useContext } from 'react';

/** The reader's color mode and how to change it, shared by the root document with the shell's picker. */
export const ThemeModeContext = createContext<{ mode: ColorMode; onChange: (mode: ColorMode) => void }>({
  mode: 'system',
  onChange: () => undefined,
});

export const useThemeMode = () => useContext(ThemeModeContext);
