import { aggregatePeaks } from './peakBars';
import { isPositiveFinite } from './positiveFinite';
import type { PeakData } from './types';

/**
 * The scale (source samples per peak) to cut peaks at for a view's zoom.
 *
 * A view's `samplesPerPixel` counts samples at the view's rate (the
 * AudioContext's); peaks count samples at the rate of the audio they were made
 * from, which can differ (a buffer decoded elsewhere, a peaks file). Cut at
 * the nearest finer whole scale, at least 1, then fit the result to the
 * clip's width with `fitPeaksToWidth`. With equal rates, or one that is not
 * a positive number, the scale is `samplesPerPixel`.
 */
export function peaksScaleAtZoom(
  samplesPerPixel: number,
  viewRate: number,
  peaksRate: number
): number {
  if (viewRate === peaksRate || !isPositiveFinite(viewRate) || !isPositiveFinite(peaksRate)) {
    return samplesPerPixel;
  }
  return Math.max(1, Math.floor((samplesPerPixel * peaksRate) / viewRate));
}

/**
 * Fit peaks cut at a whole scale to a width in whole pixels (#1279).
 * Each pixel takes the extremes of the bins it overlaps, as a variable-tempo
 * segment does. Count from the start each time so rounding cannot accumulate.
 * Empty slices stay empty. A slice that fits needs no new arrays.
 */
export function fitPeaksToWidth(peaks: PeakData, width: number): PeakData {
  const { length, bits } = peaks;
  if (length === 0 || length === width || !Number.isSafeInteger(width) || width < 0) {
    return peaks;
  }
  const fullScale = 2 ** (bits - 1);
  const data = peaks.data.map((channel) => {
    const fitted = bits === 8 ? new Int8Array(width * 2) : new Int16Array(width * 2);
    for (let x = 0; x < width; x++) {
      const start = Math.floor((x * length) / width);
      const end = Math.ceil(((x + 1) * length) / width);
      const peak = aggregatePeaks(channel, bits, start, end);
      if (peak) {
        fitted[2 * x] = peak.min * fullScale;
        fitted[2 * x + 1] = peak.max * fullScale;
      }
    }
    return fitted;
  });
  return { length: width, bits, data };
}

/**
 * A whole zoom (`samplesPerPixel`) at which a view needs no finer peaks than
 * these, whose scale is `peaksScale`: `peaksScaleAtZoom` of it, and of every
 * zoom above it, is never below `peaksScale`.
 * Peaks can only be resampled to a coarser scale.
 */
export function finestZoomOfPeaks(peaksScale: number, viewRate: number, peaksRate: number): number {
  if (viewRate === peaksRate || !isPositiveFinite(viewRate) || !isPositiveFinite(peaksRate)) {
    return peaksScale;
  }
  return Math.ceil((peaksScale * viewRate) / peaksRate);
}
