/**
 * Where a multitrack timeline is drawn to, past what it holds (#851). Both
 * arguments and the result are in one unit: seconds, or pixels at the
 * current scale.
 *
 * The timeline has no end: it is drawn one to two visible widths past its
 * reach, the further of the visible right edge and the playhead. The end
 * moves in steps of one visible width, so it changes only when the reach
 * crosses a step, and always beyond the visible right edge: nothing on
 * screen grows, only the scroll range does, and scrolling right always finds
 * more timeline. Because the reach includes the visible right edge, the end
 * never comes back past what is on screen (scrolling back left shrinks only
 * what is off screen).
 *
 * React keeps the reach in seconds, so its anchored zoom computes the end at
 * the new scale: in a zoom in the new right edge is earlier than the reach,
 * in a zoom out at most one new visible width past it, so the window is
 * still inside the result. `<daw-editor>` keeps its scroll position in
 * pixels through a zoom and passes pixels.
 *
 * Both editors draw to `max(what the timeline holds, endlessTimelineEnd(…))`.
 *
 * @param reach - the further of the visible right edge and the playhead. A
 *   value that is not a finite number of 0 or more counts as 0.
 * @param visible - the width of the view. With no width measured yet (0, or
 *   not a finite number above 0), the result is the reach itself.
 */

import { isPositiveFinite } from './positiveFinite';
export function endlessTimelineEnd(reach: number, visible: number): number {
  const from = isPositiveFinite(reach) ? reach : 0;
  if (!isPositiveFinite(visible)) return from;
  return (Math.floor(from / visible) + 2) * visible;
}
