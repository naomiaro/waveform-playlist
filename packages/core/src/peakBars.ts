import type { Peaks, Bits } from './types';

/**
 * How a waveform's bars are painted: `'normal'` paints the peak region,
 * `'inverted'` paints the regions without audio (the background behind the
 * canvas then shows as the bars).
 */
export type WaveformDrawMode = 'inverted' | 'normal';

/**
 * Result of aggregating peaks over a range.
 *
 * Invariants (assumed from valid waveform input):
 * - min and max are normalized to [-1, 1] by dividing by 2^(bits-1)
 * - min <= max (min-of-mins, max-of-maxes of the interleaved min/max peak format)
 * - Values are finite (derived from integer typed arrays)
 *
 * Construct via aggregatePeaks() — do not create directly.
 */
export interface AggregatedPeak {
  min: number;
  max: number;
}

/**
 * Canvas fillRect parameters for a single waveform bar.
 * width >= 0 and height >= 0 when the peak values are in [-1, 1] with min <= max.
 */
export interface BarRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The distance in peaks (one peak is one pixel) from one bar to the next, in
 * both editors: `barWidth + barGap` rounded up to a whole number, and at
 * least 1. A fractional step would read a bar's peaks from the middle of a
 * min/max pair; rounding up keeps the step at or above the bar for a gap of 0
 * or more, so bars never overlap. A step under one pixel, or one that is not
 * a number, would not move the loop over the bars. The bar itself keeps its
 * `barWidth`.
 */
export function barStep(barWidth: number, barGap: number): number {
  const step = Math.ceil(barWidth + barGap);
  return step >= 1 ? step : 1;
}

/**
 * Aggregates peaks over a range of interleaved min/max pairs.
 * Finds min-of-mins and max-of-maxes, normalized by bit depth.
 *
 * @param data - Interleaved peak data [min0, max0, min1, max1, ...]
 * @param bits - Bit depth (8 or 16)
 * @param startIndex - First peak index (not array index — peak i is at data[i*2], data[i*2+1])
 * @param endIndex - One past the last peak index to include
 * @returns Normalized { min, max } or null if startIndex is out of bounds
 */
export function aggregatePeaks(
  data: Peaks,
  bits: Bits,
  startIndex: number,
  endIndex: number
): AggregatedPeak | null {
  if (startIndex * 2 + 1 >= data.length) {
    return null;
  }

  const maxValue = 2 ** (bits - 1);
  let minPeak = data[startIndex * 2] / maxValue;
  let maxPeak = data[startIndex * 2 + 1] / maxValue;

  for (let p = startIndex + 1; p < endIndex; p++) {
    if (p * 2 + 1 >= data.length) break;
    const pMin = data[p * 2] / maxValue;
    const pMax = data[p * 2 + 1] / maxValue;
    if (pMin < minPeak) minPeak = pMin;
    if (pMax > maxPeak) maxPeak = pMax;
  }

  return { min: minPeak, max: maxPeak };
}

function clampToFullScale(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/**
 * Scales a drawn peak by a linear gain (a clip's gain), clamped to full
 * scale so a boosted bar never leaves its channel. Display-only: the
 * underlying peak data is untouched, so a gain change needs no peak
 * regeneration. A negative (phase-inverting) gain scales by magnitude; a
 * non-finite gain is ignored.
 *
 * @returns the same object at unity gain (the hot path allocates nothing)
 */
export function scalePeakByGain(peak: AggregatedPeak, gain: number): AggregatedPeak {
  if (gain === 1 || !Number.isFinite(gain)) {
    return peak;
  }
  const factor = Math.abs(gain);
  // Clamp BOTH values on BOTH sides. Zoomed in on low-frequency content a
  // bar's min is often positive (or its max negative): {min: 0.6, max: 0.9}
  // at gain 2 would otherwise leave min at 1.2, outside the channel.
  return {
    min: clampToFullScale(peak.min * factor),
    max: clampToFullScale(peak.max * factor),
  };
}

/**
 * Computes canvas fillRect parameters for a single waveform bar. The bar
 * covers the peak's real range: a bar whose min and max are both above the
 * centre line (zoomed in on low-frequency audio) stays above it.
 *
 * @param x - Bar x position in canvas coordinates
 * @param barWidth - Width of the bar in pixels
 * @param halfHeight - Half the waveform height (center line y)
 * @param minPeak - Normalized min peak value (negative below the centre line)
 * @param maxPeak - Normalized max peak value (positive above the centre line)
 * @param drawMode - 'normal' draws the peak region, 'inverted' draws the non-peak regions
 * @returns Array of BarRect — 1 rect for 'normal', 2 rects for 'inverted'
 */
export function calculateBarRects(
  x: number,
  barWidth: number,
  halfHeight: number,
  minPeak: number,
  maxPeak: number,
  drawMode: WaveformDrawMode
): BarRect[] {
  const above = maxPeak * halfHeight;
  const below = minPeak * halfHeight;

  if (drawMode === 'normal') {
    return [{ x, y: halfHeight - above, width: barWidth, height: above - below }];
  }

  // Inverted: draw areas WITHOUT audio (top gap + bottom gap)
  return [
    { x, y: 0, width: barWidth, height: halfHeight - above },
    { x, y: halfHeight - below, width: barWidth, height: halfHeight + below },
  ];
}

/**
 * Adds a rectangle to the current canvas path with rounded corners (a
 * waveform bar's pill-shaped caps, a piano-roll note). Falls back to square
 * corners on canvases without roundRect (Safari < 16, Firefox < 112)
 * instead of throwing.
 *
 * The caller owns beginPath()/fill() so all bars of a chunk batch into a
 * single fill — including evenodd complement fills for inverted mode.
 *
 * @param ctx - Canvas context whose current path is being built
 * @param rect - The rectangle, e.g. a bar rect from calculateBarRects
 * @param radius - Corner radius (barWidth/2 for a bar; roundRect spec-clamps on short bars)
 */
export function addBarToPath(ctx: CanvasRenderingContext2D, rect: BarRect, radius: number): void {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(rect.x, rect.y, rect.width, rect.height, radius);
  } else {
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
  }
}

/**
 * Computes the first bar position (in global pixel coordinates) that could
 * affect a given canvas chunk.
 *
 * A bar at position X extends from X to X+barWidth-1, so we need bars where
 * barStart + barWidth > canvasStartGlobal.
 *
 * @param canvasStartGlobal - Global pixel offset of the canvas chunk
 * @param barWidth - Width of each bar in pixels
 * @param step - Bar stride, from barStep()
 * @returns The first bar's global position (always >= 0 when step >= barWidth; caller clamps to 0)
 */
export function calculateFirstBarPosition(
  canvasStartGlobal: number,
  barWidth: number,
  step: number
): number {
  return Math.floor((canvasStartGlobal - barWidth + step) / step) * step;
}
