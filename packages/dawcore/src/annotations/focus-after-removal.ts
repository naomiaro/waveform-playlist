/**
 * Where focus goes in an annotation widget (the editor's lane, a
 * `<daw-annotation-list>`) when the ids of its track change while focus is on
 * one of its annotations (#723): core's `annotationFocusAfterChange`, the rule
 * both editors share, applied to the changes a track makes before the widget
 * is drawn again. Internal.
 */
import { annotationFocusAfterChange } from '@waveform-playlist/core';
import type { IdsChange } from './track-flush';

/**
 * The changes since the widget was last drawn (one batch): the item focused
 * when the batch began, the order drawn then with every rename of the batch
 * applied, and the track's Tab stop memory then (renamed too). Each change
 * decides again from this, so a page that reads the annotations between two
 * changes (two flushes) gets the result of one change.
 */
export interface FocusBatch {
  /** The focused item's index in `order`. */
  readonly focusedIndex: number;
  /** The id the focused item had when it was drawn. */
  readonly drawnId: string;
  readonly order: readonly string[];
  readonly memory: string | null;
}

/**
 * A batch begins at the first change after a draw, with focus on `focusedId`;
 * null when it is not drawn. `memory` is the track's Tab stop memory as the
 * change left it: the track has already moved it through the change's renames
 * (`TrackSelection.settle`), so it is taken back to its id before the change,
 * and `decideFocus` applies the renames once.
 */
export function beginFocusBatch(
  drawn: readonly string[],
  focusedId: string,
  memory: string | null,
  change: IdsChange
): FocusBatch | null {
  const focusedIndex = drawn.indexOf(focusedId);
  if (focusedIndex < 0) return null;
  const before = [...change.renamed].find(([, to]) => to === memory)?.[0];
  return { focusedIndex, drawnId: focusedId, order: drawn, memory: before ?? memory };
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
 * One change of the batch: its renames are applied to the batch, and the
 * annotation focused when the batch began, under its id now, decides. Removed:
 * its neighbour (core's rule) takes focus and the Tab stop memory. Still there
 * under a new id: it keeps focus. Otherwise focus is not moved and the memory
 * is the batch's. `after` is the ids the track holds now.
 */
export function decideFocus(
  batch: FocusBatch,
  change: IdsChange,
  after: readonly string[]
): FocusDecision {
  const rename = (id: string) => change.renamed.get(id) ?? id;
  const next: FocusBatch =
    change.renamed.size === 0
      ? batch
      : {
          ...batch,
          order: batch.order.map(rename),
          memory: batch.memory === null ? null : rename(batch.memory),
        };
  const focusedNow = next.order[next.focusedIndex];
  const moved = annotationFocusAfterChange(focusedNow, next.order, after);
  if (moved) return { batch: next, focus: moved.id, memory: moved.id };
  const renamed = focusedNow !== next.drawnId && after.includes(focusedNow);
  return { batch: next, focus: renamed ? focusedNow : null, memory: next.memory };
}
