import { warnOfOldTicks } from '../oldTicks';
import type { AnnotationData } from '../types';
import { freezeAnnotations } from './devFreeze';
import { isSameAnnotationList } from './sameList';
import {
  annotationListProblem,
  annotationProblemMessage,
  compareAnnotationOrder,
} from './listRules';
import type { AnnotationProblem } from './listRules';

/**
 * The owner of a list of annotations. The app makes one and gives it to a
 * provider; everything that reads the annotations reads them here, and every
 * change is a call to `set` or `update`.
 */
export interface AnnotationStore {
  /**
   * The current annotations, in time order (by `startBeat` in a beat-based
   * list, else by `start`; among annotations that start together, by end, so
   * a zero-length one comes first; equal ones keep the order they were given
   * in: core's `compareAnnotationOrder`). The same array until a change.
   * Never write to it: outside production builds it is frozen.
   */
  getAnnotations(): readonly AnnotationData[];
  /**
   * Be told after every change, with what the change was (`renamed` is empty
   * for a change by `set` or `update`). A store of the app's own may call the
   * listener with nothing: no rename. Returns the function that unsubscribes.
   */
  subscribe(listener: (change?: AnnotationStoreChange) => void): () => void;
  /**
   * Replace the annotations. The list is stored in time order; a list that
   * breaks a rule (see `createAnnotationStore`) throws a `TypeError` and
   * changes nothing.
   */
  set(annotations: readonly AnnotationData[]): void;
  /**
   * Change the annotations: `fn` gets the current array and returns the next.
   * The change is applied before `update` returns, so the next call's
   * `current` already holds it. Returning `current` changes nothing. The
   * list returned is stored in time order and checked as `set` checks it.
   */
  update(fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]): void;
  /**
   * Give the annotation `from` the id `to`, keeping its place, times and
   * text, and tell subscribers it was a rename (`change.renamed`), so what
   * follows an annotation by its id (the selection) can follow it. Changes
   * nothing when `from` is not held, `to` is empty or equal to `from`, or
   * another annotation has `to`. `beforeChange` sees it as any change; if the
   * list it returns does not hold `to` in place of `from`, it is not a rename.
   * A rename made with `set` or `update` is a removal and an add. Optional
   * for a store of the app's own: the library's list renames with `update`
   * where it is missing, and the selection is then cleared.
   */
  rename?(from: string, to: string): void;
}

/** What a change of an annotation store was, given to its subscribers. */
export interface AnnotationStoreChange {
  /**
   * Old id to new id, for each annotation `rename` gave a new id. What holds
   * an id (the selection, focus, the Tab stop) follows a rename only when its
   * id is gone after the change: an id still listed, as in a swap from a
   * store of the app's own, keeps it (`annotationIdAfterChange`).
   */
  readonly renamed: ReadonlyMap<string, string>;
}

const NO_RENAMES: ReadonlyMap<string, string> = new Map();

export interface AnnotationStoreOptions {
  /**
   * The app's rule for every change. Gets the proposed list (in time order,
   * checked) and the current one, returns the list to store (which is put in
   * time order and checked too): `next` to accept, `current` to refuse,
   * or another list to adjust (e.g. clamp an edge so it does not overlap).
   * An adjusted list with the same content as the current one changes nothing:
   * the store keeps the array it has and tells nobody. Returning `next` itself
   * always counts as a change, as without a rule. The same content: the same
   * annotations in the same order, every field with the same value. An object
   * of your own in a field is compared by identity: replace it to change it,
   * since a change made inside it is not seen.
   * Not called for the initial list. A throw from it reaches the caller of
   * `set` or `update`, and the store keeps its value.
   */
  beforeChange?: (
    next: readonly AnnotationData[],
    current: readonly AnnotationData[]
  ) => readonly AnnotationData[];
}

const holds = (list: readonly AnnotationData[], id: string) => list.some((a) => a.id === id);

function invalid(message: string): TypeError {
  return new TypeError('[waveform-playlist] Invalid annotations: ' + message);
}

/** A beat that is given (not undefined or null) is a finite number. */
const isBadBeat = (beat: number | undefined) => beat != null && !Number.isFinite(beat);

/** Every annotation has numeric `start` and `end` (and beats, when given), and the ids are unique. */
function validateShape(list: readonly AnnotationData[]): void {
  if (!Array.isArray(list)) throw invalid('expected an array.');
  const seen = new Set<string>();
  for (const annotation of list) {
    const { id, start, end, startBeat, endBeat } = annotation ?? ({} as AnnotationData);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      throw invalid(
        `annotation "${String(id)}" needs numeric start and end (got ${typeof start} and ${typeof end}). ` +
          'Parse text formats first, e.g. parseAeneas() from @waveform-playlist/annotations.'
      );
    }
    if (isBadBeat(startBeat) || isBadBeat(endBeat)) {
      throw invalid(`annotation "${String(id)}" has a startBeat or endBeat that is not a number.`);
    }
    if (seen.has(id)) throw invalid(`two annotations have the id "${id}".`);
    seen.add(id);
    warnOfOldTicks(annotation, 'annotation');
  }
}

/** `list` in time order (stable): `list` itself when it already is. */
function inTimeOrder(list: readonly AnnotationData[]): readonly AnnotationData[] {
  const ordered = list.every((a, i) => i === 0 || compareAnnotationOrder(list[i - 1], a) <= 0);
  return ordered ? list : [...list].sort(compareAnnotationOrder);
}

/**
 * One `update` of `store`, unless the list `fn` returns breaks a rule of a
 * list (a time out of range, #1141; #960: one kind, no annotation ending
 * before it starts, no overlap):
 * then nothing changes and the rule broken is returned, for the caller to
 * warn with; else null. The editors' own edits write through it, so an edit
 * the store would refuse (an Escape that would put an edge back over an
 * annotation the app added during the drag, an app's annotation control) is refused, not thrown. A
 * list of the wrong shape (not an array, a time that is not a number, two
 * annotations with one id) still throws, checked before the rules, as a throw
 * from `beforeChange` does.
 */
export function updateAnnotationsIfValid(
  store: Pick<AnnotationStore, 'update'>,
  fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]
): AnnotationProblem | null {
  let problem: AnnotationProblem | null = null;
  store.update((current) => {
    const next = fn(current);
    if (next === current) return current;
    validateShape(next);
    problem = annotationListProblem(inTimeOrder(next));
    return problem ? current : next;
  });
  return problem;
}

/** The list to store: checked, in time order, and following the rules of `listRules.ts` (#960). */
function prepare(list: readonly AnnotationData[]): readonly AnnotationData[] {
  validateShape(list);
  const ordered = inTimeOrder(list);
  const problem = annotationListProblem(ordered);
  if (problem) throw invalid(annotationProblemMessage(problem));
  return ordered;
}

/**
 * Make an annotation store holding `initial` (empty when absent), in time
 * order. Throws a `TypeError` for an invalid list, here and from `set` and
 * `update`: an annotation without numeric `start` and `end`, a `startBeat` or
 * `endBeat` that is given and not a finite number, a time out of range (a
 * `start` or `end` below 0 or at `CLIP_TIME_LIMIT_SECONDS` and past on the
 * clip-time grid, a given beat below 0 or at 2^32 and past; #1141), two with one id, a list that
 * mixes beat-based annotations (both beats set) with seconds-based ones,
 * an annotation that ends before it starts, or two that overlap (touching is
 * allowed). A beat-based list is judged on the grid of its beats, a seconds-based one on
 * the clip-time grid (#960).
 */
export function createAnnotationStore(
  initial: readonly AnnotationData[] = [],
  options: AnnotationStoreOptions = {}
): Required<AnnotationStore> {
  let annotations = freezeAnnotations(prepare(initial));
  const { beforeChange } = options;
  const listeners = new Set<{ listener: (change?: AnnotationStoreChange) => void }>();

  const commit = (proposed: readonly AnnotationData[], rename?: readonly [string, string]) => {
    if (proposed === annotations) return;
    let next = prepare(proposed);
    if (beforeChange) {
      const adjusted = beforeChange(next, annotations);
      if (adjusted === annotations) return;
      if (adjusted !== next) {
        next = prepare(adjusted);
        // The rule put back what is held (it rounds, or locks): no change.
        if (isSameAnnotationList(next, annotations)) return;
      }
    }
    annotations = freezeAnnotations(next);
    const renamed =
      rename && holds(next, rename[1]) && !holds(next, rename[0]) ? new Map([rename]) : NO_RENAMES;
    const change: AnnotationStoreChange = { renamed };
    for (const entry of [...listeners]) {
      if (!listeners.has(entry)) continue;
      try {
        entry.listener(change);
      } catch (error) {
        console.warn('[waveform-playlist] Error in an annotation store subscriber:', error);
      }
    }
  };

  return {
    getAnnotations: () => annotations,
    subscribe(listener) {
      // Each call gets its own entry, so one function subscribed twice is told twice.
      const entry = { listener };
      listeners.add(entry);
      return () => {
        listeners.delete(entry);
      };
    },
    set(next) {
      commit(next);
    },
    update(fn) {
      commit(fn(annotations));
    },
    rename(from, to) {
      const at = annotations.findIndex((a) => a.id === from);
      if (at < 0 || !to || to === from || holds(annotations, to)) return;
      const next = [...annotations];
      next[at] = { ...annotations[at], id: to };
      commit(next, [from, to]);
    },
  };
}
