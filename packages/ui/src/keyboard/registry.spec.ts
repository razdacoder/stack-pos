// covers: spec 0005 AC-8 (scopes, conflicts in development, text fields).
import { describe, expect, it, vi } from 'vitest';
import { kbdKeys, normalizeKeys, ROOT_SCOPE, ShortcutConflictError, ShortcutRegistry } from './registry.js';

const shortcut = (id: string, keys: string, scope = ROOT_SCOPE, global = false) => ({
  id,
  keys,
  label: id,
  scope,
  global,
  onTrigger: vi.fn<(event: KeyboardEvent) => void>(),
});

/** A stand in for a KeyboardEvent, enough for tinykeys' matcher. */
const press = (key: string, modifiers: string[] = []) =>
  ({
    key,
    code: '',
    getModifierState: (name: string) => modifiers.includes(name),
  }) as unknown as KeyboardEvent;

describe('normalizeKeys', () => {
  it('compares presses whatever the order and case', () => {
    expect(normalizeKeys('Shift+$mod+k').normalized).toBe(normalizeKeys('$mod+Shift+K').normalized);
    expect(normalizeKeys('F2').normalized).not.toBe(normalizeKeys('F3').normalized);
  });

  it('refuses sequences', () => {
    expect(() => normalizeKeys('g h')).toThrow(ShortcutConflictError);
  });
});

describe('ShortcutRegistry', () => {
  it('fires only the top scope and global shortcuts', () => {
    const registry = new ShortcutRegistry(true);
    registry.register(shortcut('sale.hold', 'F2', 'sale'));
    registry.register(shortcut('payment.cash', 'F2', 'payment'));
    registry.register(shortcut('app.search', '$mod+k', ROOT_SCOPE, true));
    const popSale = registry.pushScope('sale', 1);
    expect(registry.match(press('F2'), false)?.id).toBe('sale.hold');
    const popPayment = registry.pushScope('payment', 2);
    expect(registry.match(press('F2'), false)?.id).toBe('payment.cash');
    expect(registry.active().map((s) => s.id)).toEqual(['payment.cash', 'app.search']);
    popPayment();
    expect(registry.match(press('F2'), false)?.id).toBe('sale.hold');
    popSale();
    expect(registry.match(press('F2'), false)).toBeUndefined();
  });

  it('puts the deepest scope on top, whatever order the scopes were pushed in', () => {
    const registry = new ShortcutRegistry(true);
    registry.pushScope('inner', 2);
    registry.pushScope('outer', 1);
    expect(registry.topScope()).toBe('inner');
  });

  it('keeps shortcuts out of text fields unless global', () => {
    const registry = new ShortcutRegistry(true);
    registry.register(shortcut('list.next', 'j'));
    registry.register(shortcut('sale.pay', 'F9', ROOT_SCOPE, true));
    expect(registry.match(press('j'), true)).toBeUndefined();
    expect(registry.match(press('j'), false)?.id).toBe('list.next');
    expect(registry.match(press('F9'), true)?.id).toBe('sale.pay');
  });

  it('throws in development when two shortcuts share keys in one scope or with a global', () => {
    const registry = new ShortcutRegistry(true);
    registry.register(shortcut('a', 'F2', 'sale'));
    expect(() => registry.register(shortcut('b', 'f2', 'sale'))).toThrow(/both use f2 in scope "sale"/);
    expect(() => registry.register(shortcut('c', 'F2', 'payment', true))).toThrow(ShortcutConflictError);
    expect(() => registry.register(shortcut('d', 'F2', 'payment'))).not.toThrow();
  });

  it('refuses reserved keys and a repeated id', () => {
    const registry = new ShortcutRegistry(true);
    for (const keys of ['F1', 'Escape', 'Shift+?']) {
      expect(() => registry.register(shortcut(`x.${keys}`, keys))).toThrow(/reserves/);
    }
    registry.register(shortcut('sale.hold', 'F2'));
    expect(() => registry.register(shortcut('sale.hold', 'F3'))).toThrow(/registered twice/);
  });

  it('logs and ignores a conflict in production', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const registry = new ShortcutRegistry(false);
    registry.register(shortcut('a', 'F2'));
    const remove = registry.register(shortcut('b', 'F2'));
    expect(error).toHaveBeenCalledOnce();
    expect(registry.match(press('F2'), false)?.id).toBe('a');
    remove();
    expect(registry.match(press('F2'), false)?.id).toBe('a');
    error.mockRestore();
  });

  it('tells subscribers when shortcuts or scopes change', () => {
    const registry = new ShortcutRegistry(true);
    const listener = vi.fn<() => void>();
    registry.subscribe(listener);
    const before = registry.snapshot();
    const remove = registry.register(shortcut('a', 'F2'));
    registry.pushScope('sale', 1)();
    remove();
    expect(listener).toHaveBeenCalledTimes(4);
    expect(registry.snapshot()).toBe(before + 4);
  });
});

describe('kbdKeys', () => {
  it('spells tinykeys keys the way Kbd reads them', () => {
    expect(kbdKeys('$mod+K')).toBe('mod+k');
    expect(kbdKeys('Shift+F2')).toBe('Shift+F2');
  });
});
