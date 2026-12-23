import {
  AlertDialog as AstryxAlertDialog,
  type AlertDialogProps as AstryxAlertDialogProps,
} from '@astryxdesign/core/AlertDialog';
import { Dialog as AstryxDialog } from '@astryxdesign/core/Dialog';
import type { ComponentProps } from 'react';
import { ShortcutScope, useScopeName } from '../../keyboard/ShortcutScope.js';

interface ScopeProps {
  /** The shortcut scope the overlay pushes while open; by default a name unique to this overlay. */
  shortcutScope?: string;
}

export type DialogProps = ComponentProps<typeof AstryxDialog> & ScopeProps;
export type AlertDialogProps = AstryxAlertDialogProps & ScopeProps;

/**
 * Astryx `Dialog` plus its own shortcut scope while open (spec 0005): the screen's shortcuts stay
 * quiet under it, and shortcuts registered inside it are the active ones. Escape closes it and focus
 * returns to the element that opened it.
 */
export function Dialog({ shortcutScope, ...props }: DialogProps) {
  const generated = useScopeName('dialog');
  return (
    <ShortcutScope name={shortcutScope ?? generated} isActive={props.isOpen}>
      <AstryxDialog {...props} />
    </ShortcutScope>
  );
}

/** Astryx `AlertDialog` plus its own shortcut scope while open, like `Dialog`. */
export function AlertDialog({ shortcutScope, ...props }: AlertDialogProps) {
  const generated = useScopeName('alert-dialog');
  return (
    <ShortcutScope name={shortcutScope ?? generated} isActive={props.isOpen}>
      <AstryxAlertDialog {...props} />
    </ShortcutScope>
  );
}
