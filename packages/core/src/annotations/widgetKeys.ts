import { isComposingKey, keyBelongsToFocusedControl, matchesKeyBinding } from '../keyboard';
import type { ShortcutBindings } from '../shortcutBindings';
import type { AnnotationShortcutAction } from './shortcuts';
import { formatAnnotationTime } from './formatTime';

/**
 * The keys of the two annotation widgets, the lane (a `listbox`) and the list
 * (a `grid`), in both editors (#723). A key acts only while focus is in one
 * of them: each widget handles its own key presses with these functions.
 */

/** The English name of the lane and of the list, the default of their label. */
export const DEFAULT_ANNOTATION_WIDGET_LABEL = 'Annotations';

/** What a widget knows when a key is pressed in it. */
export interface AnnotationWidgetState {
  /** How many annotations the widget shows. */
  count: number;
  /** The annotation the widget's Tab stop is on (-1 when there is none). */
  index: number;
  /** The annotation at `index` is the selected one. */
  selected: boolean;
  /** The boundaries can be edited. */
  editable: boolean;
}

const BOUNDARY_ACTIONS: ReadonlySet<AnnotationShortcutAction> = new Set([
  'moveStartEarlier',
  'moveStartLater',
  'moveEndEarlier',
  'moveEndLater',
]);

const SELECTION_ACTIONS: ReadonlySet<AnnotationShortcutAction> = new Set([
  'selectPrevious',
  'selectNext',
  'selectFirst',
  'selectLast',
]);

function applies(action: AnnotationShortcutAction, state: AnnotationWidgetState): boolean {
  if (SELECTION_ACTIONS.has(action)) return state.count > 0;
  if (action === 'clearSelection') return state.selected;
  if (BOUNDARY_ACTIONS.has(action)) return state.editable && state.selected;
  return state.index >= 0; // playActive
}

/**
 * The annotation action a key press in a widget means, or `null` when it
 * means none there: a held key (repeat), a key the focused field owns (a text
 * field, a button inside a row: `keyBelongsToFocusedControl`), a key bound to
 * no action, or an action that does not apply now. The selection keys need
 * annotations, Escape (deselect) a selected annotation, the boundary keys a
 * selected annotation and `editable`, Enter (play) an annotation at the Tab
 * stop. The first action in `bindings` order whose binding matches decides.
 */
export function annotationWidgetAction(
  event: KeyboardEvent,
  bindings: ShortcutBindings<AnnotationShortcutAction>,
  state: AnnotationWidgetState
): AnnotationShortcutAction | null {
  if (event.repeat) return null;
  if (isComposingKey(event)) return null;
  if (keyBelongsToFocusedControl(event)) return null;
  for (const action of Object.keys(bindings) as AnnotationShortcutAction[]) {
    if (!bindings[action].some((binding) => matchesKeyBinding(event, binding))) continue;
    return applies(action, state) ? action : null;
  }
  return null;
}

/**
 * The index a navigation action moves to among `count` annotations from the
 * Tab stop at `index` (-1: none). From a `selected` annotation, next and
 * previous move one and wrap. With nothing selected they select the
 * annotation at the Tab stop, as the first ArrowDown in a native listbox
 * with nothing selected selects the focused option; from no Tab stop, next
 * goes to the first and previous to the last. Home and End go to the first
 * and the last. `null` with no annotations and for an action that does not
 * navigate.
 */
export function annotationIndexAfter(
  action: AnnotationShortcutAction,
  count: number,
  index: number,
  selected: boolean
): number | null {
  if (count <= 0) return null;
  const isStep = action === 'selectNext' || action === 'selectPrevious';
  if (isStep && !selected && index >= 0 && index < count) return index;
  switch (action) {
    case 'selectFirst':
      return 0;
    case 'selectLast':
      return count - 1;
    case 'selectNext':
      return index < 0 || index >= count - 1 ? 0 : index + 1;
    case 'selectPrevious':
      return index <= 0 ? count - 1 : index - 1;
    default:
      return null;
  }
}

/**
 * The accessible name of a box in the lane: its label and its time range
 * (`Intro 0:01.000–0:03.500`), the range alone for an empty or blank label.
 * It holds no English word: the label is the app's text.
 */
export function annotationBoxName(label: string, start: number, end: number): string {
  const range = formatAnnotationTime(start) + '–' + formatAnnotationTime(end);
  const shown = label.trim();
  return shown === '' ? range : shown + ' ' + range;
}

/**
 * The list's row keys (the grid pattern): F2 on a row moves focus into its
 * fields and buttons (`'enter'`), Escape inside an entered row moves it back
 * to the row (`'leave'`). These two are the pattern's, not remappable.
 */
export function annotationRowKey(event: KeyboardEvent, entered: boolean): 'enter' | 'leave' | null {
  if (isComposingKey(event)) return null;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  if (!entered && event.key === 'F2') return 'enter';
  if (entered && event.key === 'Escape') return 'leave';
  return null;
}

/** Where focus goes after a change of the annotations: see {@link annotationFocusAfterChange}. */
export interface AnnotationFocusTarget {
  /** The annotation that takes focus. */
  id: string;
  /**
   * The focused annotation was removed: the target becomes the widget's Tab
   * stop memory, the Tab stop while nothing is selected.
   */
  removed: boolean;
}

const NO_RENAMES: ReadonlyMap<string, string> = new Map();

/**
 * The id that whatever holds `id` (the selection, the Tab stop memory, focus,
 * `<daw-annotation-list>`'s row being edited) holds after a change of the annotations, in both
 * editors: its own while the annotations `after` the change still hold it,
 * else the id the change renamed it to (`renamed`: old id to new id, as an
 * annotation store reports it). `undefined` when it is gone and was not
 * renamed. In a swap (`a` to `b` and `b` to `a`) the holder stays on its id;
 * in a framework's node reuse (`a` deleted from `a, b, c` by renaming `a` to
 * `b` and `b` to `c`) a holder of `b` stays on `b`, and one of `a` moves to
 * `b`.
 */
export function annotationIdAfterChange(
  id: string,
  after: readonly string[],
  renamed: ReadonlyMap<string, string>
): string | undefined {
  return after.includes(id) ? id : renamed.get(id);
}

/**
 * Where focus goes in an annotation widget when the annotations change while
 * focus is on `focusedId`, in both editors (maintainer): focus stays on an id
 * that is still there, also when the change renamed it (a swap: see
 * {@link annotationIdAfterChange}); an id that is gone keeps focus under the
 * id it was renamed to (`renamed`: old id to new id, as an annotation store
 * reports it); a removed one passes it to the next
 * annotation, in the order `before` the change, that is still there, else to
 * the nearest one before it that is still there. `null` when focus stays:
 * the annotation is still there, or none is left.
 */
export function annotationFocusAfterChange(
  focusedId: string,
  before: readonly string[],
  after: readonly string[],
  renamed: ReadonlyMap<string, string> = NO_RENAMES
): AnnotationFocusTarget | null {
  const left = new Set(after);
  if (left.has(focusedId)) return null;
  const newId = renamed.get(focusedId);
  if (newId !== undefined) return { id: newId, removed: false };
  // Others renamed in the same change are found under their new ids.
  const order = before.map((id) => renamed.get(id) ?? id);
  const index = before.indexOf(focusedId);
  if (index < 0) return null;
  for (let i = index + 1; i < order.length; i++) {
    if (left.has(order[i])) return { id: order[i], removed: true };
  }
  for (let i = index - 1; i >= 0; i--) {
    if (left.has(order[i])) return { id: order[i], removed: true };
  }
  return null;
}
