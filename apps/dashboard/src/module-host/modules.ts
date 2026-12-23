import type { JsonSettings } from '@stackpos/core';
import type { ComponentType } from 'react';

/** Props of a module's settings form: the effective values and a save callback. */
export interface ModuleSettingsFormProps {
  readonly value: Readonly<JsonSettings>;
  readonly onSave: (settings: JsonSettings) => void;
  readonly saving: boolean;
}

/** One module's dashboard half, as the dashboard registry lists it (spec 0004). */
export interface DashboardModuleEntry {
  readonly name: string;
  /** Navigation entries; each path starts with `/<key>`. */
  readonly nav: readonly { readonly to: string; readonly label: string }[];
  /** The module's settings form, from `@stackpos/module-<key>/dashboard`. None while it has no settings. */
  readonly settingsForm?: ComponentType<ModuleSettingsFormProps>;
}

/** The module key a path belongs to: its first segment. */
export function moduleKeyOf(pathname: string): string {
  return pathname.split('/').filter(Boolean)[0] ?? '';
}
