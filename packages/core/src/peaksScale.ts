import { isPositiveFinite } from './positiveFinite';

/**
 * The scale (source samples per peak) to cut peaks at for a view's zoom.
 *
 * A view's `samplesPerPixel` counts samples at the view's rate (the
 * AudioContext's); peaks count samples at the rate of the audio they were made
 * from, which can differ (a buffer decoded elsewhere, a peaks file). Scaled by
 * the ratio of the two, the peaks fill the clip's box and lie under the same
 * time as the ruler and the playhead. A whole number, at least 1: peaks are
 * resampled to whole scales only. With equal rates, or one that is not a
 * positive number, it is `samplesPerPixel`.
 */
export function peaksScaleAtZoom(
  samplesPerPixel: number,
  viewRate: number,
  peaksRate: number
): number {
  if (viewRate === peaksRate || !isPositiveFinite(viewRate) || !isPositiveFinite(peaksRate)) {
    return samplesPerPixel;
  }
  return Math.max(1, Math.round((samplesPerPixel * peaksRate) / viewRate));
}

/**
 * The finest whole zoom (the smallest `samplesPerPixel`) a view can draw peaks
 * of this scale at: `peaksScaleAtZoom` of it is never finer than `peaksScale`.
 * Peaks can only be resampled to a coarser scale.
 */
export function finestZoomOfPeaks(peaksScale: number, viewRate: number, peaksRate: number): number {
  if (viewRate === peaksRate || !isPositiveFinite(viewRate) || !isPositiveFinite(peaksRate)) {
    return peaksScale;
  }
  return Math.ceil((peaksScale * viewRate) / peaksRate);
}
