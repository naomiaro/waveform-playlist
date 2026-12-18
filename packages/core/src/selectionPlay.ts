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

/** A selection as the editors keep it, in seconds: `start <= end`, both 0 or later. */
export interface StoredSelection {
  readonly start: number;
  readonly end: number;
}

/**
 * The selection two requested times give: in order, each held at 0 or later.
 * `null` for a pair that is none, which changes nothing: a time that is NaN
 * (or, from plain JavaScript, does not convert to a number), or a start that
 * is not finite, which is no place for the cursor. One rule for both editors.
 */
export function storedSelection(start: number, end: number): StoredSelection | null {
  // The result is checked, not the arguments: a NaN in either makes it NaN,
  // and so does a value that does not convert.
  const from = Math.max(0, Math.min(start, end));
  if (!Number.isFinite(from)) return null;
  return { start: from, end: Math.max(0, start, end) };
}

/**
 * Where a play that is running, or waiting to start, ends once the selection
 * has been set to `selection`; it starts again at the selection's start. A
 * range is played to its end, open-ended while looping is on (the loop holds
 * the bounds). A collapsed selection is a cursor move, and the play goes on
 * open-ended (`undefined`). Whatever end the play had is gone in each case.
 * One rule for both editors.
 */
export function newSelectionPlayEnd(
  selection: StoredSelection,
  isLooping: boolean
): number | undefined {
  return selection.end > selection.start && !isLooping ? selection.end : undefined;
}
