import { DEFAULT_ANNOTATION_LANE_HEIGHT, drawnPixels } from '@waveform-playlist/core';
import { parseHtmlInteger } from './html-numbers';

/**
 * The whole pixels a given height is drawn at, or null when it cannot be
 * drawn: a string is read by HTML's integer rules, a number is taken as it
 * is; either is then held to core's `drawnPixels` (cut to whole, from 1 to
 * `MAX_PIXELS`), as React's `<WaveformAnnotationBoxes height>` is.
 */
function laneHeightPixels(given: unknown): number | null {
  if (typeof given === 'string') {
    const parsed = parseHtmlInteger(given);
    return parsed === null ? null : drawnPixels(parsed);
  }
  return typeof given === 'number' ? drawnPixels(given) : null;
}

/** Whether a given height can be drawn: whole pixels from 1 to 2147483647. */
export function isValidAnnotationLaneHeight(given: unknown): boolean {
  return laneHeightPixels(given) !== null;
}

/** The height a lane is drawn at: the given one in whole pixels, or core's default when it cannot be drawn. */
export function annotationLaneHeight(given: unknown): number {
  return laneHeightPixels(given) ?? DEFAULT_ANNOTATION_LANE_HEIGHT;
}
