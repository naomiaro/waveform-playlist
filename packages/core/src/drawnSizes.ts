/**
 * The sizes both editors draw a waveform and an annotation lane with: which
 * numbers can be drawn, and the default drawn in place of one that cannot.
 * React's `<WaveformViewOptions>`, `<WaveformAnnotationBoxes height>` and
 * `<WaveformTimescale height>`, and dawcore's `wave-height`, `bar-width`,
 * `bar-gap`, `<daw-annotation-track height>` and its ruler, read these. Each editor reads its own
 * input (dawcore reads attribute text by HTML's rules first) and gives its
 * own warning; the rule and the default are these. A string is read by
 * HTML's rules ({@link numberUnder}), in both editors.
 */

import { numberUnder, type NumberRule } from './htmlNumbers';
import { isPositiveFinite } from './positiveFinite';
import { MIN_TARGET_SIZE } from './trackButtonLook';

/**
 * Height in pixels of one channel of a track's waveform, when none is given:
 * the lowest round height whose row has room for a track's name, buttons,
 * volume and pan (`trackSliderMinHeights`).
 */
export const DEFAULT_WAVE_HEIGHT = 100;

/**
 * Height in pixels of a clip's header, its 1 px line included, when none is
 * given: the header moves the clip, so it is one pointer target high. A row
 * with headers is this much higher; the waveform keeps its height.
 */
export const DEFAULT_CLIP_HEADER_HEIGHT = MIN_TARGET_SIZE;

/** Width in pixels of a waveform bar, when none is given. */
export const DEFAULT_BAR_WIDTH = 1;

/** Space in pixels between two waveform bars, when none is given. */
export const DEFAULT_BAR_GAP = 0;

/**
 * Width in pixels of the playhead line, when none is given: React's
 * `<WaveformViewOptions progressBarWidth>` default and dawcore's `<daw-playhead>`.
 * It does not follow the bar width or the gap.
 */
export const DEFAULT_PLAYHEAD_WIDTH = 1;

/** Height in pixels of an annotation lane, when none is given. */
export const DEFAULT_ANNOTATION_LANE_HEIGHT = 32;

/** Height in pixels of the timescale strip (dawcore's ruler), when none is given. */
export const DEFAULT_TIMESCALE_HEIGHT = 30;

/** Height in pixels of the tracks area when no track is loaded, when none is given. */
export const DEFAULT_EMPTY_TRACKS_HEIGHT = 200;

/**
 * The largest whole number of pixels: above it `<canvas height>` falls back
 * to its default (a reflected `unsigned long`). It also keeps a reflected
 * attribute in plain digits (`String(1e21)` is "1e+21").
 */
export const MAX_PIXELS = 2147483647;

/**
 * The whole pixels a height means, or `null` when it cannot be drawn: a
 * finite number is cut to whole pixels (as a native `unsigned long` property
 * does), text is read by HTML's integer rules (`"40px"` is 40, as
 * `<canvas height>` reads it), and either must then be from 1 to
 * {@link MAX_PIXELS}. For a waveform's height, an annotation lane's height
 * and the timescale strip's height.
 */
export function drawnPixels(value: unknown): number | null {
  return numberUnder(value, WHOLE_PIXELS_RULE);
}

/** Whether a bar width can be drawn: a finite number above 0. */
export function isValidBarWidth(value: number): boolean {
  return isPositiveFinite(value);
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

/** Whole pixels from 1 to {@link MAX_PIXELS}, read by HTML's integer rules: a height. */
export const WHOLE_PIXELS_RULE: NumberRule = {
  kind: 'integer',
  isValid: (n) => n >= 1 && n <= MAX_PIXELS,
};

/**
 * Whole pixels from 0 to {@link MAX_PIXELS}, read by HTML's integer rules: a
 * height where 0 means "nothing drawn" (the empty tracks area).
 */
export const WHOLE_PIXELS_OR_ZERO_RULE: NumberRule = {
  kind: 'integer',
  isValid: (n) => n >= 0 && n <= MAX_PIXELS,
};

/** A number above 0, read by HTML's float rules: a zoom, a width. */
export const POSITIVE_RULE: NumberRule = { kind: 'float', isValid: (n) => n > 0 };

/**
 * A playback rate: any finite number, read by HTML's float rules. Which rates
 * play is the audio element's decision (`HTMLMediaElement.playbackRate`: in
 * our runs Chromium took 0 and 0.0625–16, Firefox 0 and every number above 0,
 * WebKit negatives too), so the rule refuses only what is not a number.
 */
export const PLAYBACK_RATE_RULE: NumberRule = { kind: 'float', isValid: () => true };

/** A bar width, read by HTML's float rules: {@link isValidBarWidth}. */
export const BAR_WIDTH_RULE: NumberRule = { kind: 'float', isValid: isValidBarWidth };

/** A bar gap, read by HTML's float rules: {@link isValidBarGap}. */
export const BAR_GAP_RULE: NumberRule = { kind: 'float', isValid: isValidBarGap };
