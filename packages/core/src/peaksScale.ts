import { isPositiveFinite } from './positiveFinite';

/**
 * The scale (source samples per peak) to cut peaks at for a view's zoom.
 *
 * A view's `samplesPerPixel` counts samples at the view's rate (the
 * AudioContext's); peaks count samples at the rate of the audio they were made
 * from, which can differ (a buffer decoded elsewhere, a peaks file). Scaled by
 * the ratio of the two, the peaks fill the clip's box and lie under the same
 * time as the ruler and the playhead, as closely as a whole scale allows:
 * peaks are resampled to whole scales only, so the drawing can be up to half a
 * sample per pixel off (0.4 % at scale 128, 0.05 % at 1024). At least 1. With
 * equal rates, or one that is not a positive number, it is `samplesPerPixel`.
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
