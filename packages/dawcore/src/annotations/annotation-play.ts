import { resumesAnnotationPlay } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';

/** What the editor reads of the `<daw-annotation-track>` whose annotation it plays. */
export interface AnnotationPlayTrack {
  readonly continuousPlay: boolean;
  readonly annotationStore: { getAnnotations(): readonly AnnotationData[] };
}

/**
 * A play OF an annotation (`playActive()` with continuous play off), running
 * or paused (#1082). `startPosition` is where it began: a Stop, or its end,
 * returns the cursor there, also after a resume part-way in. `track` is null
 * once the track has left the editor: its annotation is gone, and a resume is
 * a plain play.
 */
export interface AnnotationPlay {
  readonly track: AnnotationPlayTrack | null;
  readonly id: string;
  readonly startPosition: number;
}

/**
 * The end a new play keeps when it carries on with the paused play of an
 * annotation (core's `resumesAnnotationPlay`, the rule of both editors), else
 * null. `paused` is the play of an annotation that was paused, or null.
 */
export function resumedAnnotationEnd(
  paused: AnnotationPlay | null,
  request: { start: number; cursor: number; hasEnd: boolean }
): number | null {
  const track = paused?.track ?? null;
  if (paused === null || track === null) return null;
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
