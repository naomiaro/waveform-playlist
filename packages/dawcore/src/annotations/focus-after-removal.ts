/**
 * Where focus goes in an annotation widget (the editor's lane, a
 * `<daw-annotation-list>`) when the ids of its track change while focus is on
 * one of its annotations (#723): core's `annotationFocusAfterChange`, the rule
 * both editors share, applied to the changes a track makes before the widget
 * is drawn again. Internal.
 */
import { annotationFocusAfterChange, annotationIdAfterChange } from '@waveform-playlist/core';
import type { IdsChange } from './track-flush';

/**
 * The changes since the widget was last drawn (one batch): the item focused
 * when the batch began, under its id now, the order drawn then with every
 * rename of the batch applied, and the track's Tab stop memory. The ids held
 * (focus, the memory) follow a rename only when they are gone (core's
 * `annotationIdAfterChange`); the order follows every rename, to find a
 * removed item's neighbours. Each change
 * decides again from this, so a page that reads the annotations between two
 * changes (two flushes) gets the result of one change.
 */
export interface FocusBatch {
  /** The id focused when the batch began, as drawn. */
  readonly drawnId: string;
  /** That id after the batch's renames, by core's rule. */
  readonly focusedId: string;
  readonly order: readonly string[];
  readonly memory: string | null;
  /** The order drawn when the batch began, renames not applied. */
  readonly drawn: readonly string[];
  /** The ids after the batch's last change: where a held focused id that
   *  `order` lost (another id renamed onto its place) finds its neighbours. */
  readonly lastAfter: readonly string[];
  /** The Tab stop memory before the batch's first change. */
  readonly startMemory: string | null;
}

/**
 * A batch begins at the first change after a draw, with focus on `focusedId`;
 * null when it is not drawn. `memory` is the track's Tab stop memory as that
 * change left it (`TrackSelection.settle` has already renamed it),
 * `startMemory` the memory before it.
 */
export function beginFocusBatch(
  drawn: readonly string[],
  focusedId: string,
  memory: string | null,
  startMemory: string | null
): FocusBatch | null {
  if (!drawn.includes(focusedId)) return null;
  return {
    drawnId: focusedId,
    focusedId,
    order: drawn,
    memory,
    drawn,
    startMemory,
    lastAfter: drawn,
  };
}

/**
 * A batch counts as one change, from what was drawn to what the track holds:
 * when the ids listed now are the ids drawn when it began, in the same order,
 * nothing moved (a rename put back, an element replaced by one with the same
 * id), whatever its earlier steps decided.
 */
export function batchChangedNothing(batch: FocusBatch, now: readonly string[]): boolean {
  return now.length === batch.drawn.length && now.every((id, i) => id === batch.drawn[i]);
}

/** A change of the annotations with no rename or removal (an entry, a move of times). */
export const NO_ID_CHANGE: IdsChange = { renamed: new Map(), removed: new Set() };

/** What one change of the batch decides. */
export interface FocusDecision {
  readonly batch: FocusBatch;
  /** The annotation that takes focus after the draw, or null: focus is not moved. */
  readonly focus: string | null;
  /** The track's Tab stop memory now. */
  readonly memory: string | null;
}

/**
 * One change of the batch: its renames are applied to the order, and to the
 * focused id and the memory by core's rule (`annotationIdAfterChange`: only
 * an id that has left the list follows its rename), and the
 * annotation focused when the batch began, under its id now, decides. Removed:
 * its neighbour (core's rule) takes focus and the Tab stop memory. Still there
 * under a new id: it keeps focus. Otherwise focus is not moved and the memory
 * is the batch's. When the ids now are the ids drawn when the batch began
 * (`batchChangedNothing`), nothing moves and the memory is the one before the
 * batch. `after` is the ids the track holds now.
 */
export function decideFocus(
  batch: FocusBatch,
  change: IdsChange,
  after: readonly string[]
): FocusDecision {
  const held = (id: string) => annotationIdAfterChange(id, after, change.renamed) ?? id;
  const renamedBatch: FocusBatch =
    change.renamed.size === 0
      ? batch
      : {
          ...batch,
          focusedId: held(batch.focusedId),
          order: batch.order.map((id) => change.renamed.get(id) ?? id),
          memory: batch.memory === null ? null : held(batch.memory),
        };
  const next: FocusBatch = { ...renamedBatch, lastAfter: after };
  // The batch so far changed nothing (one change from what was drawn): no move, the memory as it began.
  if (batchChangedNothing(batch, after))
    return { batch: next, focus: null, memory: batch.startMemory };
  const focusedNow = next.focusedId;
  // A held id another id was renamed onto in `order` (an insert by index
  // keys) finds its neighbours in the ids after the change before this one.
  const before = next.order.includes(focusedNow) ? next.order : batch.lastAfter;
  const moved = annotationFocusAfterChange(focusedNow, before, after);
  if (moved) return { batch: next, focus: moved.id, memory: moved.id };
  const renamed = focusedNow !== next.drawnId && after.includes(focusedNow);
  return { batch: next, focus: renamed ? focusedNow : null, memory: next.memory };
}
