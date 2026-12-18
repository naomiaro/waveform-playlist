/** A play with an end, and the highlighted selection, in seconds. */
export interface SelectionPlayRequest {
  /** Where the play starts. */
  readonly start: number;
  /** Where it ends; `undefined` for a play with no end. */
  readonly end: number | undefined;
  readonly selectionStart: number;
  /** Not above `selectionStart`: no range is highlighted. */
  readonly selectionEnd: number;
}

/** Times this close, in seconds, are the same place. */
const SAME_TIME_SECONDS = 1e-6;

/**
 * Whether a play is the highlighted selection being played. One rule for both
 * editors.
 *
 * It may start inside the selection (a play from the cursor after a Pause)
 * but always runs to the selection's end. A play of an annotation whose range
 * is the selection's is one too. While the selection is what plays, continuous
 * play has no effect, and a Stop, or the end, returns the cursor to the
 * selection's start. A play that carries on a paused play of an annotation
 * (`resumesAnnotationPlay`) is never one: the editors do not ask.
 */
export function isSelectionPlay(request: SelectionPlayRequest): boolean {
  const { start, end, selectionStart, selectionEnd } = request;
  return (
    end !== undefined &&
    selectionEnd > selectionStart &&
    start >= selectionStart - SAME_TIME_SECONDS &&
    start < selectionEnd &&
    Math.abs(end - selectionEnd) < SAME_TIME_SECONDS
  );
}
