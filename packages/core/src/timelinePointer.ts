/**
 * The position a pointer on the timeline (a seek, a selection's edge) stands
 * for, in the unit of its arguments: the snapped one, from the start of the
 * timeline to its `end`, since the grid line nearest to a pointer at the end
 * can lie past what is drawn. A snap that gave no number (an app's own
 * function can answer anything) leaves the pointer's own position.
 */
export function timelinePointerPosition(pointer: number, snapped: number, end: number): number {
  const position = Number.isFinite(snapped) ? snapped : pointer;
  return Math.min(Math.max(0, position), end);
}
