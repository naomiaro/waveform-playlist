import {
  annotationIdAfterChange,
  annotationPlayEnd,
  resumesAnnotationPlay,
} from '@waveform-playlist/core';
import type { AnnotationData, AnnotationPlayEnd } from '@waveform-playlist/core';

/** What the editor reads of the `<daw-annotation-track>` whose annotation it plays. */
export interface AnnotationPlayTrack {
  readonly continuousPlay: boolean;
  readonly annotationStore: { getAnnotations(): readonly AnnotationData[] };
  /** Where the track is in the page now: a resume needs it in the editor. */
  closest(selectors: string): Element | null;
}

/**
 * A play OF an annotation (a click on it, Enter or `playActive()`, with
 * continuous play off), running or paused (#1082). `startPosition` is where it
 * began: a Stop, or its end, returns the cursor there, also after a resume
 * part-way in.
 */
export interface AnnotationPlay {
  readonly track: AnnotationPlayTrack;
  readonly id: string;
  readonly startPosition: number;
  /** Its range is the highlighted selection's (core's `isSelectionPlay`):
   *  continuous play has no effect on it. A resume is never one. */
  readonly playsSelection: boolean;
}

/** A play asked for that waits for the engine or the audio context. */
export interface StartingPlay {
  /** The editor's play counter when it was asked for: a later one makes it obsolete. */
  readonly request: number;
  /** Where it starts. */
  from: number;
  end: number | undefined;
  annotationPlay: AnnotationPlay | null;
  /** Where a Stop returns the cursor when that is not the play's start, else null. */
  stopReturn: number | null;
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

/**
 * Where a play of an annotation ends now (core's `annotationPlayEnd`, the rule
 * of both editors, #1295). `heldEnd` is the end the play has: it keeps it when
 * the annotation is gone, or its track has left `editor`.
 */
export function playedAnnotationEnd(
  play: AnnotationPlay,
  editor: Element,
  heldEnd: number,
  position: number
): AnnotationPlayEnd {
  const { track, id } = play;
  const annotation =
    track.closest('daw-editor') === editor
      ? track.annotationStore.getAnnotations().find((a) => a.id === id)
      : undefined;
  return annotationPlayEnd({ annotation, heldEnd, position });
}

/** `play` with the id its annotation has after a rename in `track`; else `play` itself. */
export function renamedAnnotationPlay<T extends AnnotationPlay | null>(
  play: T,
  track: AnnotationPlayTrack,
  renamed: ReadonlyMap<string, string>
): T {
  if (play === null || play.track !== track) return play;
  const after = track.annotationStore.getAnnotations().map((a) => a.id);
  const id = annotationIdAfterChange(play.id, after, renamed) ?? play.id;
  return id === play.id ? play : { ...play, id };
}
