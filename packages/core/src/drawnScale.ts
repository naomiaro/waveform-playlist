import { isPositiveFinite } from './positiveFinite';

/**
 * How many pixels of the viewport one CSS pixel of an element is, up and down,
 * under a `zoom` or a `transform: scale` on it or around it. These change its
 * `getBoundingClientRect()`, and neither its own lengths nor what a `translateY()`
 * on something in it is counted in. 1 for an element with no box.
 *
 * For a box that is not rotated or skewed: the rect of one that is, is a rect
 * around it, whose height does not say how it is scaled.
 *
 * `offsetHeight` is rounded: less than a pixel apart is no scale.
 */
export function drawnScaleY(element: HTMLElement): number {
  const { offsetHeight } = element;
  const { height } = element.getBoundingClientRect();
  const drawn = height / offsetHeight;
  return isPositiveFinite(drawn) && Math.abs(height - offsetHeight) >= 1 ? drawn : 1;
}
