import type { KeyBinding, KeyboardShortcut } from './keyboard';
import { frozenBindings } from './shortcutBindings';
import type { ShortcutBindings } from './shortcutBindings';

export type { ShortcutBindings };

/**
 * The built-in key bindings of both editors, in one place: React's
 * `<KeyboardShortcuts>` / `usePlaybackShortcuts` and dawcore's
 * `<daw-keyboard-shortcuts>` read these, so a key means the same in both.
 * The annotation keys are `DEFAULT_ANNOTATION_SHORTCUTS`
 * (`annotations/shortcuts.ts`).
 *
 * A binding names only the modifiers it needs: Ctrl, Meta and Alt left unset
 * must not be held (`matchesKeyBinding`). Space and S also refuse Shift, which
 * an unset `shiftKey` would let through.
 */

export type PlaybackShortcutAction = 'playPause' | 'stop' | 'rewindToStart';
export type SplittingShortcutAction = 'splitAtPlayhead';
export type UndoShortcutAction = 'undo' | 'redo';

export const DEFAULT_PLAYBACK_SHORTCUTS: ShortcutBindings<PlaybackShortcutAction> = frozenBindings({
  playPause: [{ key: ' ', shiftKey: false }],
  stop: [{ key: 'Escape' }],
  rewindToStart: [{ key: '0' }],
});

export const DEFAULT_SPLITTING_SHORTCUTS: ShortcutBindings<SplittingShortcutAction> =
  frozenBindings({
    splitAtPlayhead: [{ key: 's', shiftKey: false }],
  });

/** Ctrl+Z / Cmd+Z, and the same with Shift for redo. */
export const DEFAULT_UNDO_SHORTCUTS: ShortcutBindings<UndoShortcutAction> = frozenBindings({
  undo: [
    { key: 'z', ctrlKey: true, shiftKey: false },
    { key: 'z', metaKey: true, shiftKey: false },
  ],
  redo: [
    { key: 'z', ctrlKey: true, shiftKey: true },
    { key: 'z', metaKey: true, shiftKey: true },
  ],
});

/**
 * The key and the modifiers a binding names, and nothing else it carries: a
 * binding handed in from plain JavaScript can hold any field
 * (`preventDefault`, an `action`), and none of them belongs to the shortcut
 * made from it. A modifier that is `null` or not given is left out.
 */
export function keyBindingOf(binding: Readonly<KeyBinding>): KeyBinding {
  return {
    key: binding.key,
    ...(binding.ctrlKey != null && { ctrlKey: binding.ctrlKey }),
    ...(binding.shiftKey != null && { shiftKey: binding.shiftKey }),
    ...(binding.metaKey != null && { metaKey: binding.metaKey }),
    ...(binding.altKey != null && { altKey: binding.altKey }),
  };
}

/** What a binding runs, with the description its shortcut carries. */
export interface ShortcutHandler {
  action: () => void;
  description?: string;
}

/**
 * The shortcuts of a set of bindings: one `KeyboardShortcut` per binding of
 * each action that has a handler, in the order of `bindings`. An action
 * without a handler gets no shortcut. A shortcut has the binding's key and
 * modifiers (`keyBindingOf`), the handler's action and its description.
 */
export function bindShortcuts<Action extends string>(
  bindings: ShortcutBindings<Action>,
  handlers: Partial<Record<Action, ShortcutHandler>>
): KeyboardShortcut[] {
  return (Object.keys(bindings) as Action[]).flatMap((name) => {
    const handler = handlers[name];
    if (!handler) return [];
    return bindings[name].map((binding) => ({
      ...keyBindingOf(binding),
      action: handler.action,
      ...(handler.description !== undefined && { description: handler.description }),
    }));
  });
}
