import type { KeyBinding, KeyboardShortcut } from './keyboard';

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

export const DEFAULT_PLAYBACK_SHORTCUTS: Record<PlaybackShortcutAction, KeyBinding[]> = {
  playPause: [{ key: ' ', shiftKey: false }],
  stop: [{ key: 'Escape' }],
  rewindToStart: [{ key: '0' }],
};

export const DEFAULT_SPLITTING_SHORTCUTS: Record<SplittingShortcutAction, KeyBinding[]> = {
  splitAtPlayhead: [{ key: 's', shiftKey: false }],
};

/** Ctrl+Z / Cmd+Z, and the same with Shift for redo. */
export const DEFAULT_UNDO_SHORTCUTS: Record<UndoShortcutAction, KeyBinding[]> = {
  undo: [
    { key: 'z', ctrlKey: true, shiftKey: false },
    { key: 'z', metaKey: true, shiftKey: false },
  ],
  redo: [
    { key: 'z', ctrlKey: true, shiftKey: true },
    { key: 'z', metaKey: true, shiftKey: true },
  ],
};

/** What a binding runs, with the description its shortcut carries. */
export interface ShortcutHandler {
  action: () => void;
  description?: string;
}

/**
 * The shortcuts of a set of bindings: one `KeyboardShortcut` per binding of
 * each action that has a handler, in the order of `bindings`. An action
 * without a handler gets no shortcut.
 */
export function bindShortcuts<Action extends string>(
  bindings: Record<Action, readonly KeyBinding[]>,
  handlers: Partial<Record<Action, ShortcutHandler>>
): KeyboardShortcut[] {
  return (Object.keys(bindings) as Action[]).flatMap((name) => {
    const handler = handlers[name];
    if (!handler) return [];
    return bindings[name].map((binding) => ({
      ...binding,
      action: handler.action,
      ...(handler.description !== undefined && { description: handler.description }),
    }));
  });
}
