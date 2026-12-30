import { annotationIdAfterChange } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';

/** What the editor reads of the `<daw-annotation-track>` whose annotation it plays. */
export interface AnnotationPlayTrack {
  readonly continuousPlay: boolean;
  readonly annotationStore: { getAnnotations(): readonly AnnotationData[] };
  /** Where the track is in the page now: a resume needs it in the editor. */
  closest(selectors: string): Element | null;
}

/** How the editor's play state names an annotation: ids are unique on one track only. */
export interface PlayedAnnotation {
  readonly track: AnnotationPlayTrack;
  readonly id: string;
}

/**
 * Whether the track is in `editor` now. Read from the page and not from the
 * annotation controller's list: a move drops the track from the list at once
 * and registers it again only on its connect timer.
 */
export function isAnnotationTrackIn(track: AnnotationPlayTrack, editor: Element): boolean {
  return track.closest('daw-editor') === editor;
}

/** `played` with the id its annotation has after a rename in `track`; else `played` itself. */
export function renamedAnnotation(
  played: PlayedAnnotation,
  track: AnnotationPlayTrack,
  renamed: ReadonlyMap<string, string>
): PlayedAnnotation {
  if (played.track !== track) return played;
  const after = track.annotationStore.getAnnotations().map((a) => a.id);
  const id = annotationIdAfterChange(played.id, after, renamed) ?? played.id;
  return id === played.id ? played : { ...played, id };
}
