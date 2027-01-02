import { isPositiveFinite } from './positiveFinite';

/** `layoutSize` is rounded: less than a pixel apart is no scale. */
function drawnScale(layoutSize: number, drawnSize: number): number {
  const scale = drawnSize / layoutSize;
  return isPositiveFinite(scale) && Math.abs(drawnSize - layoutSize) >= 1 ? scale : 1;
}

/**
 * How many pixels of the viewport one CSS pixel of an element is, up and down,
 * under a `zoom` or a `transform: scale` on it or around it. These change its
 * `getBoundingClientRect()`, and neither its own lengths nor what a `translateY()`
 * on something in it is counted in. 1 for an element with no box.
 *
 * For a box that is not rotated or skewed: the rect of one that is, is a rect
 * around it, whose height does not say how it is scaled.
 */
export function drawnScaleY(element: HTMLElement): number {
  return drawnScale(element.offsetHeight, element.getBoundingClientRect().height);
}

/** As `drawnScaleY`, sideways: pixels of the viewport in a CSS pixel of its width. */
export function drawnScaleX(element: HTMLElement): number {
  return drawnScale(element.offsetWidth, element.getBoundingClientRect().width);
}
