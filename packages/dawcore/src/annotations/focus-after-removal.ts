/**
 * Where focus goes in an annotation widget (the editor's lane, a
 * `<daw-annotation-list>`) when the ids of its track change while focus is on
 * one of its annotations (#723): core's `annotationFocusAfterChange`, the rule
 * both editors share, applied to a track's change. Internal.
 */
import { annotationFocusAfterChange } from '@waveform-playlist/core';
import type { AnnotationFocusTarget } from '@waveform-playlist/core';
import type { IdsChange } from './track-flush';

/**
 * The annotation focus moves to after `change`, or null when focus stays.
 * `drawn` is the widget's annotations as drawn, the order before the change;
 * `after` the ids the track holds now.
 */
export function focusTargetAfter(
  change: IdsChange,
  focusedId: string,
  drawn: readonly string[],
  after: readonly string[]
): AnnotationFocusTarget | null {
  if (!change.renamed.has(focusedId) && !change.removed.has(focusedId)) return null;
  return annotationFocusAfterChange(focusedId, drawn, after, change.renamed);
}
