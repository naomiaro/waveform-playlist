/**
 * Viewport arithmetic for virtual scrolling: which part of a timeline is
 * visible and which fixed-width chunks of it need to exist. The work done is
 * bounded by the visible range, never by the total width.
 */

import { isPositiveFinite } from './positiveFinite';

/** How many container widths the visible range is widened by on each side. */
export const VIEWPORT_OVERSCAN = 1.5;

/** Smallest scroll change, in pixels, that recomputes the visible range. */
export const VIEWPORT_SCROLL_THRESHOLD = 100;

/**
 * The window width assumed where there is no `window`: a server render, and
 * the render that hydrates it, which must draw the same chunks.
 */
export const SERVER_WINDOW_WIDTH = 1024;

/**
 * The visible region with an overscan buffer on both sides, so chunks are
 * mounted slightly before they scroll into view.
 */
export function calculateViewportBounds(
  scrollLeft: number,
  containerWidth: number,
  bufferRatio: number = VIEWPORT_OVERSCAN
): { visibleStart: number; visibleEnd: number } {
  const buffer = containerWidth * bufferRatio;
  return {
    visibleStart: Math.max(0, scrollLeft - buffer),
    visibleEnd: scrollLeft + containerWidth + buffer,
  };
}

/** Whether a scroll change is large enough to recompute the visible range. */
export function shouldUpdateViewport(
  oldScrollLeft: number,
  newScrollLeft: number,
  threshold: number = VIEWPORT_SCROLL_THRESHOLD
): boolean {
  return Math.abs(oldScrollLeft - newScrollLeft) >= threshold;
}

/**
 * The container width assumed before the first measurement: `window.innerWidth`,
 * {@link SERVER_WINDOW_WIDTH} where there is no `window`.
 */
export function initialViewportWidth(): number {
  return typeof window !== 'undefined' ? window.innerWidth : SERVER_WINDOW_WIDTH;
}

/**
 * The visible range before the first scroll measurement: from 0 to the window
 * width plus the overscan. Without an argument the window is
 * {@link initialViewportWidth}'s (`window.innerWidth`, 1024 when there is no
 * `window`).
 */
export function initialVisibleRange(windowWidth?: number): {
  visibleStart: number;
  visibleEnd: number;
} {
  const width = windowWidth ?? initialViewportWidth();
  return { visibleStart: 0, visibleEnd: width * (1 + VIEWPORT_OVERSCAN) };
}

/**
 * Inclusive indices of the chunks that intersect [visibleStart, visibleEnd).
 * Chunk i covers [originX + i * chunkWidth, originX + (i + 1) * chunkWidth),
 * and the last one ends at totalWidth. Computed with floor and ceil, no loop.
 * Returns null when nothing is visible, when an argument is not a finite
 * number, or when totalWidth or chunkWidth is not above 0.
 */
export function visibleChunkRange(
  totalWidth: number,
  chunkWidth: number,
  visibleStart: number,
  visibleEnd: number,
  originX = 0
): { first: number; last: number } | null {
  if (
    !isPositiveFinite(totalWidth) ||
    !isPositiveFinite(chunkWidth) ||
    !Number.isFinite(visibleStart) ||
    !Number.isFinite(visibleEnd) ||
    !Number.isFinite(originX)
  ) {
    return null;
  }
  const start = visibleStart - originX;
  const end = visibleEnd - originX;
  if (!(start < totalWidth) || !(end > 0)) return null;

  const first = Math.max(0, Math.floor(start / chunkWidth));
  const last = Math.min(Math.ceil(totalWidth / chunkWidth), Math.ceil(end / chunkWidth)) - 1;
  return first <= last ? { first, last } : null;
}

/**
 * The indices `first..last` of {@link visibleChunkRange}, or an empty array.
 * The array has one entry per visible chunk, so a huge finite visible range
 * allocates a large array; the range is the caller's. Past 2^53 the values
 * are unspecified, but the call ends.
 */
export function getVisibleChunkIndices(
  totalWidth: number,
  chunkWidth: number,
  visibleStart: number,
  visibleEnd: number,
  originX = 0
): number[] {
  const range = visibleChunkRange(totalWidth, chunkWidth, visibleStart, visibleEnd, originX);
  if (!range) return [];
  // Counted loop: above 2^53 `i++` would not change `i`. The count is bounded by
  // the visible span in chunks, since floor and ceil can land far apart there.
  const count = Math.min(
    range.last - range.first,
    Math.ceil((visibleEnd - visibleStart) / chunkWidth) + 1
  );
  const indices: number[] = [];
  for (let k = 0; k <= count; k++) indices.push(range.first + k);
  return indices;
}
