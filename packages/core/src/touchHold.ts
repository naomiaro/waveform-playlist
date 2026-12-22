/**
 * Dragging with a finger where a view is touch-optimized (React's
 * `touchOptimized`, `<daw-editor touch-optimized>`): the finger holds still
 * for `TOUCH_HOLD_DELAY` before a drag starts, so that a swipe that begins on
 * a clip header or a handle scrolls. Both editors use these.
 */

/** How long, in milliseconds, a finger holds before a drag starts. */
export const TOUCH_HOLD_DELAY = 250;

/** How far, in CSS pixels in any direction, the finger may move while it holds. */
export const TOUCH_HOLD_TOLERANCE = 5;

/** True when a finger that has moved by `dx` and `dy` CSS pixels no longer holds: no drag starts. */
export function leavesTouchHold(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > TOUCH_HOLD_TOLERANCE;
}

/**
 * The `touch-action` of what is dragged after a hold: until the hold is over
 * the browser may scroll and pinch-zoom from it. With `none`, the value of a
 * part a finger drags at once, a swipe on it scrolls nothing.
 */
export const TOUCH_HOLD_ACTION = 'manipulation';
