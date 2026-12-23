import { useContext, useEffect, useId, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { ScopeContext, useRegistry } from './context.js';
import type { RegisteredShortcut, ShortcutDefinition } from './registry.js';

export interface ShortcutScopeProps {
  /** A name for the scope, unique among scopes open at the same time (`sale`, `payment`). */
  name: string;
  /** Pushes the scope only while true (a dialog's scope while it is open). Default `true`. */
  isActive?: boolean;
  children: ReactNode;
}

/**
 * Pushes a shortcut scope for a screen or an overlay. While it is the deepest open scope, its
 * shortcuts (plus global ones) are the only ones that fire.
 */
export function ShortcutScope({ name, isActive = true, children }: ShortcutScopeProps) {
  const registry = useRegistry('ShortcutScope');
  const parent = useContext(ScopeContext);
  const depth = parent.depth + 1;
  const open = isActive && parent.isActive;
  useEffect(() => (open ? registry.pushScope(name, depth) : undefined), [registry, name, depth, open]);
  return <ScopeContext value={{ name, depth, isActive: open }}>{children}</ScopeContext>;
}

/** A scope name unique to this component, for overlays that open more than one at a time. */
export function useScopeName(prefix: string): string {
  return `${prefix}${useId()}`;
}

/**
 * Registers a shortcut for as long as the component is mounted and its scope is open. It belongs to
 * the nearest `ShortcutScope` unless `scope` names another. The handler may change on every render.
 */
export function useShortcut({ id, keys, label, scope, global = false, onTrigger }: ShortcutDefinition): void {
  const registry = useRegistry('useShortcut');
  const nearest = useContext(ScopeContext);
  const handler = useRef(onTrigger);
  useEffect(() => {
    handler.current = onTrigger;
  });
  const scopeName = scope ?? nearest.name;
  useEffect(() => {
    // Inside a closed scope (a closed dialog that keeps its content mounted) nothing is registered.
    if (!nearest.isActive) return undefined;
    return registry.register({
      id,
      keys,
      label,
      scope: scopeName,
      global,
      onTrigger: (event) => handler.current(event),
    });
  }, [registry, nearest.isActive, id, keys, label, scopeName, global]);
}

/** The shortcuts that can fire right now, kept current as scopes open and close. */
export function useActiveShortcuts(): RegisteredShortcut[] {
  const registry = useRegistry('useActiveShortcuts');
  useSyncExternalStore(registry.subscribe, registry.snapshot, registry.snapshot);
  return registry.active();
}
