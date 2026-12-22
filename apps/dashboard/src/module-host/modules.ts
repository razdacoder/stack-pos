/** One module's dashboard half, as the dashboard registry lists it (spec 0004). */
export interface DashboardModuleEntry {
  readonly name: string;
  /** Navigation entries; each path starts with `/<key>`. */
  readonly nav: readonly { readonly to: string; readonly label: string }[];
}

/** The module key a path belongs to: its first segment. */
export function moduleKeyOf(pathname: string): string {
  return pathname.split('/').filter(Boolean)[0] ?? '';
}
