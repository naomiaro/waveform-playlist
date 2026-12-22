/**
 * Where a running play of an annotation ends (#1295). One rule for both
 * editors.
 *
 * A play OF an annotation (a click or Enter on a box or a list row,
 * `playActive()`; with continuous play off) ends at the end the annotation has
 * now, not at the one it had when the play started: an edge moved, a
 * neighbour with linked endpoints, a tempo change and an Undo all count. One
 * that is no longer in the list has no end to follow, and the play keeps the
 * last one it had. A play that has reached the end, because it was moved to
 * the playhead or behind it, is over.
 *
 * "Now" is the list as it is committed: an edge drag moves the end at its
 * release, not while it is drawn.
 */
export interface AnnotationPlayEndRequest {
  /** The annotation being played, as the list holds it now; `undefined` when it is gone. */
  readonly annotation: { readonly end: number } | undefined;
  /** The end the play has, in seconds. */
  readonly heldEnd: number;
  /** Where the play is, in seconds. */
  readonly position: number;
}

export interface AnnotationPlayEnd {
  /** Where the play ends from here on, in seconds. */
  readonly end: number;
  /** The play is at its end or past it: playback stops now. */
  readonly isOver: boolean;
}

export function annotationPlayEnd(request: AnnotationPlayEndRequest): AnnotationPlayEnd {
  const end = request.annotation?.end ?? request.heldEnd;
  return { end, isOver: request.position >= end };
}
