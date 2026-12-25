/**
 * The waveform at the closest zooms, in both editors: a line through the
 * audio's samples in place of bars. A bar is drawn from its lowest to its
 * highest sample; with one sample per pixel these are equal and it has no
 * height. Which zooms have the line and where it runs are here; each editor
 * makes its own canvas calls.
 */
import { scalePeakByGain } from './peakBars';
import { peaksScaleAtZoom } from './peaksScale';
import { isPositiveFinite } from './positiveFinite';
import type { Bits, PeakData, Peaks } from './types';

/** The line is drawn at this many samples per pixel and closer. */
const MAX_LINE_ZOOM = 2;

/**
 * Two CSS pixels wide: at any height and slope the line then fills at least
 * one whole pixel with its colour, as a bar does. A line of one pixel that
 * lies between two rows (silence, in the middle) is drawn at half strength.
 */
export const SAMPLE_LINE_STYLE = {
  lineWidth: 2,
  lineJoin: 'round',
  lineCap: 'round',
} as const satisfies Partial<CanvasRenderingContext2D>;

/**
 * How many of the peaks' own samples fill a pixel where a waveform is drawn as
 * a line, or undefined where it is drawn as bars: farther out than 2 of them
 * per pixel, or with peaks coarser than one sample each. The rates are those of
 * `peaksScaleAtZoom`; without them the zoom counts the peaks' own samples.
 */
export function sampleLineZoom(
  peaksScale: number,
  samplesPerPixel: number,
  viewRate = 0,
  peaksRate = 0
): number | undefined {
  if (peaksScale !== 1 || !isPositiveFinite(samplesPerPixel)) return undefined;
  const scaled =
    viewRate !== peaksRate && isPositiveFinite(viewRate) && isPositiveFinite(peaksRate);
  const zoom = scaled ? (samplesPerPixel * peaksRate) / viewRate : samplesPerPixel;
  return zoom <= MAX_LINE_ZOOM ? zoom : undefined;
}

/**
 * The scale to make peaks at for a view's zoom: a peak for each sample where
 * the waveform is a line, else `peaksScaleAtZoom`.
 */
export function generatedPeaksScale(
  samplesPerPixel: number,
  viewRate: number,
  peaksRate: number
): number {
  const isLine = sampleLineZoom(1, samplesPerPixel, viewRate, peaksRate) !== undefined;
  return isLine ? 1 : peaksScaleAtZoom(samplesPerPixel, viewRate, peaksRate);
}

/**
 * Peaks of one sample each, to be drawn as a line at `zoom`
 * (`sampleLineZoom`). `width` is the clip's box in pixels; samples that end
 * before it fill only their own part. `played` is how many samples the clip
 * plays: cut the peaks one sample longer and the line of a clip whose
 * source goes on, the left half of a split, ends on its way to the next
 * sample, where the right half begins.
 */
export function sampleLinePeaks(
  peaks: PeakData,
  zoom: number,
  { played = Infinity, width = Infinity }: { played?: number; width?: number } = {}
): PeakData {
  const samples = Math.min(played, peaks.length);
  const length = Math.min(width, Math.ceil(samples / zoom));
  return { ...peaks, length, lineSamplesPerPixel: zoom };
}

/** A line through samples, in the coordinates of a canvas. */
export interface SampleLine {
  /** Min/max pairs of one sample each. */
  readonly data: Peaks;
  readonly bits: Bits;
  /** Where sample `start` is. Each sample is at the pixel of its own time. */
  readonly x: number;
  readonly samplesPerPixel: number;
  /** Half the waveform height (the centre line's y). */
  readonly halfHeight: number;
  /** As `scalePeakByGain` applies it. Default: 1. */
  readonly gain?: number;
  /** The samples drawn, `end` not included. Default: all. */
  readonly start?: number;
  readonly end?: number;
}

/**
 * Adds to the current path what a line shows between two x positions, with the
 * samples beside them, so that parts drawn apart (two canvases, a redraw of a
 * region) meet with no seam. The line goes on to the sample at `end`; past the
 * last sample its level is held for that sample's length. It stays wholly
 * inside the waveform's height.
 *
 * The caller owns beginPath()/stroke() and sets `SAMPLE_LINE_STYLE`.
 */
export function addSampleLineToPath(
  ctx: CanvasRenderingContext2D,
  line: SampleLine,
  from: number,
  to: number
): void {
  const { data, bits, x, samplesPerPixel, halfHeight, gain = 1 } = line;
  const count = Math.floor(data.length / 2);
  const start = Math.max(0, line.start ?? 0);
  const end = Math.min(count, line.end ?? count);
  if (!(start < end) || !isPositiveFinite(samplesPerPixel)) return;

  const { lineWidth } = SAMPLE_LINE_STYLE;
  const sampleAt = (px: number) => start + (px - x) * samplesPerPixel;
  // A sample more than the line's width reaches: its slope shapes the join.
  const first = Math.max(Math.floor(start), Math.floor(sampleAt(from - lineWidth)) - 1);
  const last = Math.min(Math.ceil(end), Math.ceil(sampleAt(to + lineWidth)) + 1);
  const fullScale = 2 ** (bits - 1);

  for (let i = first; i <= last; i++) {
    const value = data[2 * Math.min(i, count - 1) + 1] / fullScale;
    const level = scalePeakByGain({ min: value, max: value }, gain).max;
    const y = Math.max(
      lineWidth / 2,
      Math.min(2 * halfHeight - lineWidth / 2, halfHeight - level * halfHeight)
    );
    const px = x + (i - start) / samplesPerPixel;
    if (i === first) ctx.moveTo(px, y);
    else ctx.lineTo(px, y);
  }
}
