import type { KeyBinding } from '../keyboard';
import { remapBindings } from '../shortcuts';
import { frozenBindings } from '../shortcutBindings';
import type { ShortcutBindings } from '../shortcutBindings';

export type AnnotationShortcutAction =
  | 'selectPrevious'
  | 'selectNext'
  | 'selectFirst'
  | 'selectLast'
  | 'clearSelection'
  | 'moveStartEarlier'
  | 'moveStartLater'
  | 'moveEndEarlier'
  | 'moveEndLater'
  | 'playActive';

/** Key remapping map — null on the consumer means "use defaults". */
export interface AnnotationShortcutMap {
  selectPrevious?: KeyBinding;
  selectNext?: KeyBinding;
  selectFirst?: KeyBinding;
  selectLast?: KeyBinding;
  clearSelection?: KeyBinding;
  moveStartEarlier?: KeyBinding;
  moveStartLater?: KeyBinding;
  moveEndEarlier?: KeyBinding;
  moveEndLater?: KeyBinding;
  playActive?: KeyBinding;
}

// A binding names no modifier: Ctrl, Meta and Alt must then not be held
// (`matchesKeyBinding`), so browser combos (Cmd+ArrowLeft = history back,
// Cmd+[ = back, etc.) never trigger annotation actions.
export const DEFAULT_ANNOTATION_SHORTCUTS: ShortcutBindings<AnnotationShortcutAction> =
  frozenBindings({
    selectPrevious: [{ key: 'ArrowUp' }, { key: 'ArrowLeft' }],
    selectNext: [{ key: 'ArrowDown' }, { key: 'ArrowRight' }],
    selectFirst: [{ key: 'Home' }],
    selectLast: [{ key: 'End' }],
    clearSelection: [{ key: 'Escape' }],
    moveStartEarlier: [{ key: '[' }],
    moveStartLater: [{ key: ']' }],
    // '{' / '}' are what event.key reports for Shift+[ / Shift+]: no explicit
    // shiftKey needed; the key value itself encodes it.
    moveEndEarlier: [{ key: '{' }],
    moveEndLater: [{ key: '}' }],
    playActive: [{ key: 'Enter' }],
  });

const ALL_ACTIONS = Object.keys(DEFAULT_ANNOTATION_SHORTCUTS) as AnnotationShortcutAction[];

/**
 * Flatten defaults + remap into a matchable list. A remapped action replaces
 * ALL of its default bindings with the single provided binding.
 */
export function resolveAnnotationShortcuts(
  remap: AnnotationShortcutMap | null
): Array<{ action: AnnotationShortcutAction; binding: KeyBinding }> {
  const bindings = remapBindings(DEFAULT_ANNOTATION_SHORTCUTS, remap);
  return ALL_ACTIONS.flatMap((action) => bindings[action].map((binding) => ({ action, binding })));
}
