/**
 * Whether a play carries on with a paused play of an annotation (#1080,
 * #1082). One rule for both editors.
 *
 * A play OF an annotation (Enter on a box or a list row, `playActive()`, and
 * in the React editor a click on a box; with continuous play off) ends at the
 * annotation's end. After a Pause, the next play keeps that end when it is
 * the same play going on: open-ended, from the cursor, with continuous play
 * still off, and the cursor still inside the annotation as it is now
 * (`start <= cursor < end`). A Stop, a seek, a cursor move or a new selection
 * while paused ends the paused play: the editor forgets the annotation, and
 * passes `undefined` here; so does a play while a take records (a recording
 * start or resume; in the React editor, a take the app has marked with
 * `setRecordingActive` or `useRecordingSession`) and a new play of an
 * annotation. Any other play is plain.
 * Other bounded plays (a selection, a play with an end of its own) do not
 * keep their end across a pause.
 */
export interface AnnotationPlayResume {
  /**
   * The annotation the paused play was a play of, as the list holds it now;
   * `undefined` when no play of an annotation is paused, or it is gone.
   */
  readonly pausedAnnotation: { readonly start: number; readonly end: number } | undefined;
  /** Where the new play starts, in seconds. */
  readonly start: number;
  /** The cursor, in seconds: where the paused play stopped. */
  readonly cursor: number;
  /** The new play has an end (or a length) of its own. */
  readonly hasEnd: boolean;
  /** Continuous play is on when the new play starts. */
  readonly continuousPlay: boolean;
}

export function resumesAnnotationPlay(request: AnnotationPlayResume): boolean {
  const annotation = request.pausedAnnotation;
  if (annotation === undefined) return false;
  if (request.hasEnd || request.continuousPlay) return false;
  if (request.start !== request.cursor) return false;
  return request.start >= annotation.start && request.start < annotation.end;
}
