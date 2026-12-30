/**
 * How far a pointer travels, in CSS pixels, before a press on the timeline is
 * a drag: a clip move or trim, an annotation's edge, a selection (the way
 * along the timeline counts), a track by its grip (up or down in
 * `<daw-editor>`, any way in the React editor). Up to and including this
 * distance the press is a click. Both editors use it.
 */
export const DRAG_THRESHOLD = 3;

/** True when a press that has moved `delta` CSS pixels (either way) is a drag. */
export function isPastDragThreshold(delta: number): boolean {
  return Math.abs(delta) > DRAG_THRESHOLD;
}
