/**
 * Utilities for converting WaveformData to PeakData format.
 * Adapted from @waveform-playlist/browser waveformDataLoader.ts.
 */

import WaveformData from 'waveform-data';
import {
  fitPeaksToWidth,
  mixPeaksToMono,
  peaksScaleAtZoom,
  sampleLinePeaks,
  sampleLineZoom,
} from '@waveform-playlist/core';
import type { PeakData, Peaks } from '@waveform-playlist/core';

/**
 * Slice and resample WaveformData with aligned source indices.
 */
function sliceAndResample(
  waveformData: WaveformData,
  samplesPerPixel: number,
  offsetSamples?: number,
  durationSamples?: number
): WaveformData | null {
  let processedData = waveformData;

  if (offsetSamples !== undefined && durationSamples !== undefined) {
    if (processedData.scale !== samplesPerPixel) {
      const sourceScale = waveformData.scale;
      const ratio = samplesPerPixel / sourceScale;

      const targetStart = Math.floor(offsetSamples / samplesPerPixel);
      const targetEnd = Math.ceil((offsetSamples + durationSamples) / samplesPerPixel);

      const sourceStart = Math.max(0, Math.floor(targetStart * ratio));
      const sourceEnd = Math.min(waveformData.length, Math.ceil(targetEnd * ratio));

      if (sourceStart >= sourceEnd) {
        return null;
      }

      processedData = processedData.slice({
        startIndex: sourceStart,
        endIndex: sourceEnd,
      });
      processedData = processedData.resample({ scale: samplesPerPixel });
    } else {
      const startIndex = Math.floor(offsetSamples / samplesPerPixel);
      const endIndex = Math.ceil((offsetSamples + durationSamples) / samplesPerPixel);
      processedData = processedData.slice({ startIndex, endIndex });
    }
  } else if (processedData.scale !== samplesPerPixel) {
    processedData = processedData.resample({ scale: samplesPerPixel });
  }

  return processedData;
}

/**
 * Extract peaks from a WaveformData object, handling all channels, mono merging,
 * slicing, and resampling.
 */
export function extractPeaks(
  waveformData: WaveformData,
  samplesPerPixel: number,
  isMono: boolean,
  offsetSamples?: number,
  durationSamples?: number
): PeakData {
  const processedData = sliceAndResample(
    waveformData,
    samplesPerPixel,
    offsetSamples,
    durationSamples
  );

  if (processedData === null) {
    const bits = waveformData.bits as 8 | 16;
    const numChannels = isMono ? 1 : waveformData.channels;
    const emptyData: Peaks[] = Array.from({ length: numChannels }, () =>
      bits === 8 ? new Int8Array(0) : new Int16Array(0)
    );
    return { length: 0, data: emptyData, bits };
  }

  const numChannels = processedData.channels;
  const bits = processedData.bits as 8 | 16;

  const channelPeaks: Peaks[] = [];
  for (let c = 0; c < numChannels; c++) {
    const channel = processedData.channel(c);
    const minArray = channel.min_array();
    const maxArray = channel.max_array();
    const len = minArray.length;

    const peaks: Peaks = bits === 8 ? new Int8Array(len * 2) : new Int16Array(len * 2);

    for (let i = 0; i < len; i++) {
      peaks[i * 2] = minArray[i];
      peaks[i * 2 + 1] = maxArray[i];
    }
    channelPeaks.push(peaks);
  }

  if (isMono && channelPeaks.length > 1) {
    return { length: channelPeaks[0].length / 2, data: [mixPeaksToMono(channelPeaks, bits)], bits };
  }

  const peakLength = channelPeaks.length > 0 ? channelPeaks[0].length / 2 : 0;
  return { length: peakLength, data: channelPeaks, bits };
}

/** A part of peaks that are samples, with the next one: its line ends on the way there. */
export function withNext(durationSamples: number | undefined): number | undefined {
  return durationSamples === undefined ? undefined : durationSamples + 1;
}

/** The view a cut is drawn in. */
export interface CutView {
  samplesPerPixel: number;
  /** The zoom before it was rounded to whole samples, for a line through them. */
  exactSamplesPerPixel?: number;
  /** The rate `samplesPerPixel` counts samples at. */
  viewRate: number;
  mono: boolean;
  /** Fit the bars to `width` at equal rates too (`exactZoomView`). */
  fits?: boolean;
  /** The width of the box the cut fills, asked only when it is fitted to it. */
  width: () => number;
}

/**
 * The zoom of a cut for a page whose own zoom can lie between whole samples
 * (beats mode lays clips out in ticks): data has whole scales, so bars are
 * fitted to the box. `samplesPerPixel` is the page's zoom rounded up; for one
 * it is not rounded from, it counts itself.
 */
export function exactZoomView(
  samplesPerPixel: number,
  exact = samplesPerPixel
): Pick<CutView, 'samplesPerPixel' | 'exactSamplesPerPixel' | 'fits'> {
  if (exact === samplesPerPixel || Math.ceil(exact) !== samplesPerPixel) return { samplesPerPixel };
  return { samplesPerPixel, exactSamplesPerPixel: exact, fits: true };
}

/**
 * Cut a part of the data (in the data's own samples; all of it without one) for
 * a zoom of the view. At another rate than the view's the cut is made at the
 * nearest finer whole scale and fitted to the box (#1279). A zoom finer than
 * the data gives the data's own scale; `PeakPipeline` cuts nothing at such a zoom.
 * At the closest zooms the cut keeps each sample, for the line drawn through them.
 */
export function cutPeaks(
  waveformData: WaveformData,
  { samplesPerPixel, exactSamplesPerPixel = samplesPerPixel, viewRate, mono, fits, width }: CutView,
  offsetSamples?: number,
  durationSamples?: number
): PeakData {
  const { scale, sample_rate: rate } = waveformData;
  const lineZoom = sampleLineZoom(scale, exactSamplesPerPixel, viewRate, rate);
  if (lineZoom) {
    const samples = extractPeaks(waveformData, 1, mono, offsetSamples, withNext(durationSamples));
    return sampleLinePeaks(samples, lineZoom, {
      played: durationSamples,
      width: rate === viewRate ? undefined : width(),
    });
  }
  const scaleAtZoom = peaksScaleAtZoom(samplesPerPixel, viewRate, rate);
  // To be fitted: 8 to 16 bins a pixel, or those there are. A multiple of the
  // data's scale takes in no samples beside a bin.
  const cutScale = fits
    ? scale * Math.max(1, Math.floor(scaleAtZoom / scale / 8))
    : Math.max(scaleAtZoom, scale);
  const peaks = extractPeaks(waveformData, cutScale, mono, offsetSamples, durationSamples);
  if (rate === viewRate && !fits) return peaks;
  return fitPeaksToWidth(peaks, width(), (durationSamples ?? 0) / cutScale);
}
