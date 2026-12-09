import { DEFAULT_ANNOTATION_LANE_HEIGHT, drawnPixels } from '@waveform-playlist/core';

/**
 * A lane's height is read by core's `drawnPixels`: a string by HTML's integer
 * rules, a number cut to whole, from 1 to `MAX_PIXELS`, as React's
 * `<WaveformAnnotationBoxes height>` is.
 */

/** Whether a given height can be drawn: whole pixels from 1 to 2147483647. */
export function isValidAnnotationLaneHeight(given: unknown): boolean {
  return drawnPixels(given) !== null;
}

/** The height a lane is drawn at: the given one in whole pixels, or core's default when it cannot be drawn. */
export function annotationLaneHeight(given: unknown): number {
  return drawnPixels(given) ?? DEFAULT_ANNOTATION_LANE_HEIGHT;
}
