import { resumesAnnotationPlay } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';

/** What the editor reads of the `<daw-annotation-track>` whose annotation it plays. */
export interface AnnotationPlayTrack {
  readonly continuousPlay: boolean;
  readonly annotationStore: { getAnnotations(): readonly AnnotationData[] };
  /** Where the track is in the page now: a resume needs it in the editor. */
  closest(selectors: string): Element | null;
}

/**
 * A play OF an annotation (`playActive()` with continuous play off), running
 * or paused (#1082). `startPosition` is where it began: a Stop, or its end,
 * returns the cursor there, also after a resume part-way in.
 */
export interface AnnotationPlay {
  readonly track: AnnotationPlayTrack;
  readonly id: string;
  readonly startPosition: number;
  /** Its range is the highlighted selection's (core's `isSelectionPlay`):
   *  continuous play has no effect on it. A resume is never one. */
  readonly playsSelection: boolean;
}

/**
 * The end a new play keeps when it carries on with the paused play of an
 * annotation (core's `resumesAnnotationPlay`, the rule of both editors), else
 * null. `paused` is the play of an annotation that was paused and may be
 * carried on (its track still in the editor, no take recording), or null.
 */
export function resumedAnnotationEnd(
  paused: AnnotationPlay | null,
  request: { start: number; cursor: number; hasEnd: boolean }
): number | null {
  if (paused === null) return null;
  const track = paused.track;
  const pausedAnnotation = track.annotationStore.getAnnotations().find((a) => a.id === paused.id);
  if (pausedAnnotation === undefined) return null;
  const resumes = resumesAnnotationPlay({
    pausedAnnotation,
    start: request.start,
    cursor: request.cursor,
    hasEnd: request.hasEnd,
    continuousPlay: track.continuousPlay,
  });
  return resumes ? pausedAnnotation.end : null;
}
