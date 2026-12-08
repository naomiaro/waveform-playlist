/**
 * Where focus goes in an annotation widget (the editor's lane, a
 * `<daw-annotation-list>`) when the ids of its track change while focus is on
 * one of its annotations (#723). Internal.
 */
import { annotationIdAfterRemoval } from '@waveform-playlist/core';
import type { IdsChange } from './track-flush';

export interface FocusTarget {
  /** The annotation that takes focus. */
  id: string;
  /** The focused annotation was removed: the target becomes the Tab stop. */
  removed: boolean;
}

/**
 * The annotation focus moves to after `change`, or null when focus stays: a
 * renamed annotation keeps focus under its new id; a removed one passes it to
 * core's `annotationIdAfterRemoval` (the next annotation of the order drawn
 * before the change that is still there, else the nearest one before it),
 * and with none left focus is not moved. `drawn` is the widget's annotations
 * as drawn, the order before the change; `after` the ids the track holds now.
 */
export function focusTargetAfter(
  change: IdsChange,
  focusedId: string,
  drawn: readonly string[],
  after: readonly string[]
): FocusTarget | null {
  const renamed = change.renamed.get(focusedId);
  if (renamed !== undefined) return { id: renamed, removed: false };
  if (!change.removed.has(focusedId)) return null;
  // Others renamed in the same change are found under their new ids.
  const before = drawn.map((id) => (id === focusedId ? id : (change.renamed.get(id) ?? id)));
  const id = annotationIdAfterRemoval(before, after, focusedId);
  return id === null ? null : { id, removed: true };
}
