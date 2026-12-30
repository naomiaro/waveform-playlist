/** Where a clip's fades are drawn, in both editors. */
import { clipFadeLengths } from './clipFades';
import type { TimelineAxis } from './timelineAxis';
import type { Fade } from './types';

/** What a clip's fades are drawn from. Its times are in seconds. */
export interface FadedClip {
  readonly start: number;
  readonly duration: number;
  readonly fadeIn?: Fade | null;
  readonly fadeOut?: Fade | null;
}

/** How one fade is drawn. */
export interface DrawnFade {
  /** In whole pixels; 0 for no fade. */
  readonly width: number;
  /** Where a tempo spreads the fade's time unevenly: the pixel of a part of its time (`fadeCurvePaths`' `xAt`). */
  readonly xAt?: (fraction: number) => number;
}

/**
 * The fades of a clip on an axis, at the lengths they play at (`clipFadeLengths`).
 *
 * On even time a width comes from the fade's own length, rounded down, never from the
 * difference of two times on the timeline: that can be a step of the double under the
 * length, and its floor a pixel narrower. On even bars it goes from the pixel of one of
 * its ends to that of the other. A width that is not a finite number is 0.
 */
export function drawnClipFades(
  { start, duration, fadeIn, fadeOut }: FadedClip,
  axis: TimelineAxis
): { readonly fadeIn: DrawnFade; readonly fadeOut: DrawnFade } {
  const lengths = clipFadeLengths(duration, fadeIn, fadeOut);
  const end = start + duration;
  return {
    fadeIn: drawnFade(axis, start, lengths.fadeIn),
    fadeOut: drawnFade(axis, end - lengths.fadeOut, lengths.fadeOut),
  };
}

function drawnFade(axis: TimelineAxis, from: number, length: number): DrawnFade {
  if (!(length > 0)) return { width: 0 };
  const { timebase, pixelAtSeconds } = axis;
  if (timebase === 'seconds') return { width: wholePixels(Math.floor(pixelAtSeconds(length))) };
  const first = pixelAtSeconds(from);
  const span = pixelAtSeconds(from + length) - first;
  const width = wholePixels(Math.round(first + span) - Math.round(first));
  if (!(span > 0)) return { width };
  const xAt = (fraction: number) =>
    ((pixelAtSeconds(from + fraction * length) - first) / span) * width;
  return { width, xAt };
}

const wholePixels = (width: number): number => (Number.isFinite(width) && width > 0 ? width : 0);
