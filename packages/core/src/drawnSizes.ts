/**
 * The sizes both editors draw a waveform and an annotation lane with: which
 * numbers can be drawn, and the default drawn in place of one that cannot.
 * React's `<WaveformViewOptions>`, `<WaveformAnnotationBoxes height>` and
 * `<WaveformTimescale height>`, and dawcore's `wave-height`, `bar-width`,
 * `bar-gap`, `<daw-annotation-track height>` and its ruler, read these. Each editor reads its own
 * input (dawcore reads attribute text by HTML's rules first) and gives its
 * own warning; the rule and the default are these.
 */

/** Height in pixels of one channel of a track's waveform, when none is given. */
export const DEFAULT_WAVE_HEIGHT = 80;

/** Width in pixels of a waveform bar, when none is given. */
export const DEFAULT_BAR_WIDTH = 1;

/** Space in pixels between two waveform bars, when none is given. */
export const DEFAULT_BAR_GAP = 0;

/** Height in pixels of an annotation lane, when none is given. */
export const DEFAULT_ANNOTATION_LANE_HEIGHT = 32;

/** Height in pixels of the timescale strip (dawcore's ruler), when none is given. */
export const DEFAULT_TIMESCALE_HEIGHT = 30;

/**
 * The largest whole number of pixels: above it `<canvas height>` falls back
 * to its default (a reflected `unsigned long`). It also keeps a reflected
 * attribute in plain digits (`String(1e21)` is "1e+21").
 */
export const MAX_PIXELS = 2147483647;

/**
 * The whole pixels a height means, or `null` when it cannot be drawn: a
 * finite number is cut to whole pixels (as a native `unsigned long` property
 * does) and must then be from 1 to {@link MAX_PIXELS}. For a waveform's
 * height, an annotation lane's height and the timescale strip's height.
 */
export function drawnPixels(value: number): number | null {
  // No finiteness test: `Math.trunc` keeps NaN (every comparison below is
  // false) and Infinity (above MAX_PIXELS).
  const pixels = Math.trunc(value);
  return pixels >= 1 && pixels <= MAX_PIXELS ? pixels : null;
}

/** Whether a bar width can be drawn: a finite number above 0. */
export function isValidBarWidth(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/**
 * Whether a bar gap can be drawn: a finite number of 0 or more. A negative
 * gap would step by less than a bar, and the bars would overlap. A gap that
 * puts the next bar less than one pixel on is valid: core's `barStep` steps
 * at least one pixel.
 */
export function isValidBarGap(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}
