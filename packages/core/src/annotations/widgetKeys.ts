import { keyBelongsToFocusedControl, matchesKeyBinding } from '../keyboard';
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
  if (keyBelongsToFocusedControl(event)) return null;
  for (const action of Object.keys(bindings) as AnnotationShortcutAction[]) {
    if (!bindings[action].some((binding) => matchesKeyBinding(event, binding))) continue;
    return applies(action, state) ? action : null;
  }
  return null;
}

/**
 * The index a navigation action moves to among `count` annotations from
 * `index` (-1: none). Next and previous wrap; from none, next goes to the
 * first and previous to the last. `null` with no annotations and for an
 * action that does not navigate.
 */
export function annotationIndexAfter(
  action: AnnotationShortcutAction,
  count: number,
  index: number
): number | null {
  if (count <= 0) return null;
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
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  if (!entered && event.key === 'F2') return 'enter';
  if (entered && event.key === 'Escape') return 'leave';
  return null;
}
