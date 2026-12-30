/**
 * The SVG path data of a clip fade's drawing, which both editors draw:
 * React's `FadeOverlay` (ui-components) and `<daw-editor>`'s fade overlays.
 */

import { fadeGainAt } from './fades';
import { DEFAULT_FADE_TYPE } from './fadeTypes';
import type { FadeType } from './types';
import { isPositiveFinite } from './positiveFinite';
import { shownValue } from './shownValue';

/** What `fadeCurvePaths` draws: one fade, in a box of `width` by `height`. */
export interface FadeCurvePathsOptions {
  /** The fade's drawn width (the box's), in the path's units. */
  readonly width: number;
  /** The box's height, in the path's units: y 0 is the top (full gain), `height` is silence. */
  readonly height: number;
  /** The fade's curve; none is `DEFAULT_FADE_TYPE`, the curve the players play. */
  readonly type?: FadeType;
  /** Which fade: a fade-in rises from the left edge, a fade-out falls to the right edge. */
  readonly side: 'fadeIn' | 'fadeOut';
  /**
   * The clip's linear gain (default 1). The curve is drawn as a fraction of
   * it; an exponential fade's shape depends on it (`fadeGainAt`).
   */
  readonly gain?: number;
  /**
   * The x of the point `fraction` (0 to 1) of the fade's time from its left
   * edge, for a fade whose time is not spread evenly over its width (beats
   * mode with a tempo that changes inside the fade). Default:
   * `fraction * width`.
   */
  readonly xAt?: (fraction: number) => number;
}

/** The path data of one fade's drawing. */
export interface FadeCurvePaths {
  /** The faded area, closed: above the curve, up to the top of the box. */
  readonly area: string;
  /** The curve alone, open, from the left edge to the right edge. */
  readonly curve: string;
}

/** Two decimals is well below a device pixel at any zoom a fade is drawn at. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * The path data of one fade's drawing, left to right as it is shown (no
 * mirror for a fade-out): the gain the players schedule (`fadeGainAt`) at
 * each point, so what is drawn is what is heard. The more of the box the
 * area covers, the quieter the clip is there. 20 to 100 segments, one per
 * unit of width between those.
 *
 * @throws RangeError when `width` or `height` is not a finite number above 0.
 */
export function fadeCurvePaths(options: FadeCurvePathsOptions): FadeCurvePaths {
  const { width, height, side, type = DEFAULT_FADE_TYPE, gain = 1, xAt } = options;
  if (!isPositiveFinite(width) || !isPositiveFinite(height)) {
    throw new RangeError(
      `fadeCurvePaths: width and height must be finite numbers above 0, got ${shownValue(width)} and ${shownValue(height)}`
    );
  }
  const fadeIn = side === 'fadeIn';
  const count = Math.ceil(Math.max(20, Math.min(width, 100)));
  const points: string[] = [];
  for (let i = 0; i <= count; i++) {
    const fraction = i / count;
    const x = xAt ? xAt(fraction) : fraction * width;
    const y = (1 - fadeGainAt(type, fraction, fadeIn, gain)) * height;
    points.push(`${round2(x)},${round2(y)}`);
  }
  const curve = points.join(' L ');
  return { area: `M ${curve} L ${round2(width)},0 L 0,0 Z`, curve: `M ${curve}` };
}
