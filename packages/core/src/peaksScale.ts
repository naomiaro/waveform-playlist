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
  return !(peaks.scale > peaksScaleAtZoom(samplesPerPixel, viewRate, peaks.sample_rate));
}

/** The view that peaks are chosen for (`wantsGeneratedPeaks`, `peaksToDraw`). */
export interface PeaksView {
  /** The zoom, in samples at `viewRate`. */
  readonly samplesPerPixel: number;
  /** The AudioContext's sample rate. */
  readonly viewRate: number;
  /**
   * Replace given peaks of another sample rate, which are drawn scaled, with
   * exact ones generated from the audio. Off by default.
   */
  readonly regeneratePeaks?: boolean;
}

/**
 * Whether a clip that has audio wants peaks generated from it at this zoom:
 * it was given none (a clip's `waveformData`, a peaks file), they are too coarse
 * for the zoom, or they are at another sample rate and `regeneratePeaks` asks
 * for exact ones. Asked at the finest zoom, it says whether to generate any.
 */
export function wantsGeneratedPeaks(
  given: { readonly scale: number; readonly sample_rate: number } | undefined,
  { samplesPerPixel, viewRate, regeneratePeaks = false }: PeaksView
): boolean {
  if (!given || !peaksReachZoom(given, samplesPerPixel, viewRate)) return true;
  return regeneratePeaks && given.sample_rate !== viewRate;
}

/**
 * Which of a clip's peaks to draw now: the given ones until generated ones are
 * both wanted (`wantsGeneratedPeaks`) and there, so nothing is blank in between.
 * Given ones that reach a zoom the generated ones do not are kept there.
 * Undefined when the clip has neither.
 */
export function peaksToDraw<T extends { readonly scale: number; readonly sample_rate: number }>(
  given: T | undefined,
  generated: T | undefined,
  view: PeaksView
): T | undefined {
  if (!given || !generated) return given ?? generated;
  if (!wantsGeneratedPeaks(given, view)) return given;
  const { samplesPerPixel, viewRate } = view;
  return peaksReachZoom(given, samplesPerPixel, viewRate) &&
    !peaksReachZoom(generated, samplesPerPixel, viewRate)
    ? given
    : generated;
}

/**
 * Fit peaks cut at a whole scale to a width in whole pixels (#1279).
 * Each pixel takes the extremes of the bins it overlaps, as a variable-tempo
 * segment does. Count from the start each time so rounding cannot accumulate.
 * Empty slices stay empty. A slice that fits needs no new arrays.
 *
 * `fullLength` is how many bins (a fraction counts) the whole clip has at the
 * scale of the cut. Where the peaks end before the clip does, they fill only
 * their own part of the width, and the result is as long as that part (#1262).
 */
export function fitPeaksToWidth(peaks: PeakData, width: number, fullLength = 0): PeakData {
  const { length, bits } = peaks;
  // Also for NaN: a clip is at least as long as the peaks cut for it.
  const bins = fullLength > length ? fullLength : length;
  if (length === 0 || bins === width || !Number.isSafeInteger(width) || width < 0) {
    return peaks;
  }
  const drawnWidth = bins === length ? width : Math.ceil((length * width) / bins);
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

/**
 * The finest zoom at which every clip has peaks to draw, the zoom limit of a
 * view. `clips` holds, for each clip, the peaks it has: its given ones, and
 * the ones generated from its audio once they are ready. The finer of a clip's
 * peaks counts; over the clips, the coarsest. A clip with no peaks sets no
 * limit. 0 is no limit.
 */
export function finestZoomOfClips(
  clips: Iterable<
    readonly ({ readonly scale: number; readonly sample_rate: number } | undefined)[]
  >,
  viewRate: number
): number {
  let limit = 0;
  for (const peaksOfClip of clips) {
    const zooms = peaksOfClip.flatMap((peaks) =>
      peaks ? [finestZoomOfPeaks(peaks.scale, viewRate, peaks.sample_rate)] : []
    );
    if (zooms.length > 0) limit = Math.max(limit, Math.min(...zooms));
  }
  return limit;
}
