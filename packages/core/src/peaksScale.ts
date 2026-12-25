import { aggregatePeaks } from './peakBars';
import { isPositiveFinite } from './positiveFinite';
import type { Bits, PeakData } from './types';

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
 * Whether pre-computed peaks are fine enough for a view's zoom. Peaks can only
 * be resampled to a coarser scale, so a zoom that needs a finer one than they
 * have (`peaksScaleAtZoom`) is out of their reach.
 */
export function peaksReachZoom(
  peaks: { readonly scale: number; readonly sample_rate: number },
  samplesPerPixel: number,
  viewRate: number
): boolean {
  const needed = peaksScaleAtZoom(samplesPerPixel, viewRate, peaks.sample_rate);
  // Nothing is finer than a peak for each sample: it reaches every zoom.
  return !(peaks.scale > Math.max(1, needed));
}

/** The view that peaks are chosen for (`wantsGeneratedPeaks`, `peaksToDraw`). */
export interface PeaksView {
  /** The zoom, in samples at `viewRate`. */
  readonly samplesPerPixel: number;
  /** The AudioContext's sample rate. */
  readonly viewRate: number;
  /**
   * Generate peaks from the audio of a clip that was given some: exact ones
   * in place of given peaks at another sample rate, which are drawn scaled, and
   * finer ones for the zooms given peaks do not reach. Off by default: the clip
   * is drawn only from what it was given.
   */
  readonly regeneratePeaks?: boolean;
}

/**
 * Whether a clip that has audio wants peaks generated from it at this zoom: it
 * was given none (a clip's `waveformData`, a peaks file), or `regeneratePeaks`
 * is on and the given ones are at another sample rate or too coarse for the
 * zoom.
 */
export function wantsGeneratedPeaks(
  given: { readonly scale: number; readonly sample_rate: number } | undefined,
  { samplesPerPixel, viewRate, regeneratePeaks = false }: PeaksView
): boolean {
  if (!given) return true;
  if (!regeneratePeaks) return false;
  return given.sample_rate !== viewRate || !peaksReachZoom(given, samplesPerPixel, viewRate);
}

/**
 * Which of a clip's peaks to draw now: the given ones where they reach the
 * zoom, until generated ones are both wanted (`wantsGeneratedPeaks`) and there.
 * Given ones that reach a zoom the generated ones do not are kept there.
 * Undefined, a blank clip, when the clip has neither, and at a zoom finer than
 * its given peaks with no generated ones to draw.
 */
export function peaksToDraw<T extends { readonly scale: number; readonly sample_rate: number }>(
  given: T | undefined,
  generated: T | undefined,
  view: PeaksView
): T | undefined {
  if (!given) return generated;
  const { samplesPerPixel, viewRate } = view;
  const drawable = peaksReachZoom(given, samplesPerPixel, viewRate) ? given : undefined;
  if (!generated || !wantsGeneratedPeaks(given, view)) return drawable;
  return peaksReachZoom(generated, samplesPerPixel, viewRate) ? generated : (drawable ?? generated);
}

/**
 * Fit peaks cut at a whole scale to a width in whole pixels (#1279).
 * Each pixel takes the extremes of the bins it overlaps, as a variable-tempo
 * segment does. Count from the start each time so rounding cannot accumulate.
 * Empty slices stay empty. A slice that fits needs no new arrays.
 *
 * `fullLength` is how many bins (a fraction counts) the whole clip has at the
 * scale of the cut: that many fill the width, not the whole bins the cut was
 * rounded up to, which would draw every sound early. Where the peaks end before
 * the clip does, they fill only their own part of the width, and the result is
 * as long as that part (#1262).
 */
export function fitPeaksToWidth(peaks: PeakData, width: number, fullLength = 0): PeakData {
  const { length, bits } = peaks;
  // Also for NaN and 0: without a length of the clip, its peaks fill the width.
  const bins = fullLength > 0 ? fullLength : length;
  const fits = bins === width && length <= width;
  if (length === 0 || fits || !Number.isSafeInteger(width) || width < 0) return peaks;
  const drawnWidth = Math.min(width, Math.ceil((length * width) / bins));
  const fullScale = 2 ** (bits - 1);
  const data = peaks.data.map((channel) => {
    const fitted = bits === 8 ? new Int8Array(drawnWidth * 2) : new Int16Array(drawnWidth * 2);
    for (let x = 0; x < drawnWidth; x++) {
      const start = Math.floor((x * bins) / width);
      const end = Math.ceil(((x + 1) * bins) / width);
      const peak = aggregatePeaks(channel, bits, start, end);
      if (peak) {
        fitted[2 * x] = peak.min * fullScale;
        fitted[2 * x + 1] = peak.max * fullScale;
      }
    }
    return fitted;
  });
  return { length: drawnWidth, bits, data };
}

/** The audio of a running take, and the view that draws it. */
export interface TakePeaksScale {
  /** How many samples the peaks were made from, at `peaksRate`. */
  readonly samples: number;
  readonly bits: Bits;
  /** The view's zoom, in samples at `viewRate`. */
  readonly samplesPerPixel: number;
  readonly viewRate: number;
  /** The rate the take is recorded at. */
  readonly peaksRate: number;
}

/**
 * The peaks of a running take, one array per channel, as the view draws them:
 * cut at `peaksScaleAtZoom`, fitted to the pixels the take fills in the view.
 * With equal rates they are the peaks as given.
 */
export function fitTakePeaks<T extends Int8Array | Int16Array>(
  peaks: readonly T[],
  { samples, bits, samplesPerPixel, viewRate, peaksRate }: TakePeaksScale
): T[] {
  if (viewRate === peaksRate || !isPositiveFinite(viewRate) || !isPositiveFinite(peaksRate)) {
    return [...peaks];
  }
  const width = Math.ceil((samples * viewRate) / (peaksRate * samplesPerPixel));
  const length = Math.floor((peaks[0]?.length ?? 0) / 2);
  return fitPeaksToWidth({ length, bits, data: [...peaks] }, width).data as T[];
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
