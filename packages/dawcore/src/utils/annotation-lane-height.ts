import { MAX_PIXELS, parseHtmlInteger } from './html-numbers';

/** Height in pixels of an annotation lane whose `<daw-annotation-track>` sets none. */
export const ANNOTATION_LANE_HEIGHT = 32;

/** The largest height: above it `<canvas height>` falls back to its default
 *  (a reflected `unsigned long`), and so does the lane. It also keeps the
 *  reflected attribute in plain digits (`String(1e21)` is "1e+21", which the
 *  integer rules read back as 1). */
export const MAX_ANNOTATION_LANE_HEIGHT = MAX_PIXELS;

/**
 * The whole pixels a given height means: a string is read by HTML's integer
 * rules, a number is cut to whole pixels (as a native `unsigned long`
 * property does); anything else, and a non-finite number, means none (null).
 */
export function laneHeightPixels(given: unknown): number | null {
  if (typeof given === 'string') return parseHtmlInteger(given);
  if (typeof given === 'number' && Number.isFinite(given)) return Math.trunc(given);
  return null;
}

/** Whether a given height can be drawn: whole pixels from 1 to 2147483647. */
export function isValidAnnotationLaneHeight(given: unknown): boolean {
  const pixels = laneHeightPixels(given);
  return pixels !== null && pixels > 0 && pixels <= MAX_ANNOTATION_LANE_HEIGHT;
}

/** The height a lane is drawn at: the given one in whole pixels, or the default when it cannot be drawn. */
export function annotationLaneHeight(given: unknown): number {
  return isValidAnnotationLaneHeight(given)
    ? (laneHeightPixels(given) as number)
    : ANNOTATION_LANE_HEIGHT;
}
