import type { KeyBinding } from '../keyboard';
import { frozenBindings } from '../shortcutBindings';
import type { ShortcutBindings } from '../shortcutBindings';

/** The keys that move a clip or one of its edges by one step. */
export type ClipStepAction =
  | 'moveEarlier'
  | 'moveLater'
  | 'trimStartEarlier'
  | 'trimStartLater'
  | 'trimEndEarlier'
  | 'trimEndLater';

/** The same edits, ten steps at a time ({@link clipStepOf}). */
export type ClipLargeStepAction =
  | 'moveFarEarlier'
  | 'moveFarLater'
  | 'trimStartFarEarlier'
  | 'trimStartFarLater'
  | 'trimEndFarEarlier'
  | 'trimEndFarLater';

/** The keys that choose another clip. */
export type ClipNavigationAction =
  | 'previousClip'
  | 'nextClip'
  | 'previousTrack'
  | 'nextTrack'
  | 'firstClip'
  | 'lastClip';

export type ClipShortcutAction =
  | ClipNavigationAction
  | ClipStepAction
  | ClipLargeStepAction
  | 'removeClip'
  | 'cancelEdit';

/** Key remapping map: an action given here has this binding in place of its defaults. */
export type ClipShortcutMap = { [Action in ClipShortcutAction]?: KeyBinding };

/**
 * The keys of a focused clip, in both editors (#1113). The arrows alone choose
 * a clip, with Shift they move it, so both name Shift's state. A binding names
 * no other modifier: Ctrl, Meta and Alt must then not be held
 * (`matchesKeyBinding`), which leaves the browser's own combinations alone. The
 * exception is `cancelEdit`, also when it is remapped: the modifiers of the key
 * that holds the edit may still be down (`clipWidgetAction`).
 */
export const DEFAULT_CLIP_SHORTCUTS: ShortcutBindings<ClipShortcutAction> = frozenBindings({
  previousClip: [{ key: 'ArrowLeft', shiftKey: false }],
  nextClip: [{ key: 'ArrowRight', shiftKey: false }],
  previousTrack: [{ key: 'ArrowUp', shiftKey: false }],
  nextTrack: [{ key: 'ArrowDown', shiftKey: false }],
  firstClip: [{ key: 'Home', shiftKey: false }],
  lastClip: [{ key: 'End', shiftKey: false }],
  moveEarlier: [{ key: 'ArrowLeft', shiftKey: true }],
  moveLater: [{ key: 'ArrowRight', shiftKey: true }],
  trimStartEarlier: [{ key: '[' }],
  trimStartLater: [{ key: ']' }],
  // What `event.key` reports for Shift+[ and Shift+].
  trimEndEarlier: [{ key: '{' }],
  trimEndLater: [{ key: '}' }],
  moveFarEarlier: [{ key: 'ArrowLeft', shiftKey: true, altKey: true }],
  moveFarLater: [{ key: 'ArrowRight', shiftKey: true, altKey: true }],
  // Alt changes the character on macOS: a US keyboard reports a quotation mark
  // for Alt with a bracket.
  trimStartFarEarlier: [
    { key: '[', altKey: true },
    { key: '\u201c', altKey: true },
  ],
  trimStartFarLater: [
    { key: ']', altKey: true },
    { key: '\u2018', altKey: true },
  ],
  trimEndFarEarlier: [
    { key: '{', altKey: true },
    { key: '\u201d', altKey: true },
  ],
  trimEndFarLater: [
    { key: '}', altKey: true },
    { key: '\u2019', altKey: true },
  ],
  removeClip: [{ key: 'Delete' }, { key: 'Backspace' }],
  cancelEdit: [{ key: 'Escape' }],
});
