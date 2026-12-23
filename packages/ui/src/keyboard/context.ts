import { createContext, useContext } from 'react';
import { ROOT_SCOPE, type ShortcutRegistry } from './registry.js';

/** The app's shortcut registry, provided by `ShortcutProvider`. */
export const RegistryContext = createContext<ShortcutRegistry | null>(null);

/**
 * The scope a component renders in, how deep it is (the deepest open scope is on top), and whether it
 * is open: a closed dialog may keep its content mounted, and hooks inside it must stay quiet.
 */
export const ScopeContext = createContext<{ name: string; depth: number; isActive: boolean }>({
  name: ROOT_SCOPE,
  depth: 0,
  isActive: true,
});

/** The registry, or a clear error when the provider is missing. */
export function useRegistry(caller: string): ShortcutRegistry {
  const registry = useContext(RegistryContext);
  if (!registry) throw new Error(`${caller} needs StackposUiProvider above it.`);
  return registry;
}
