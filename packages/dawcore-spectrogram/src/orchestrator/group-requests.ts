import { MAX_CANVAS_WIDTH, SPECTROGRAM_DEFAULTS } from '@waveform-playlist/core';
import { computePaddedFftRange } from '../computation/fftSampleRange';
import { segmentSampleAt } from '../computation/segmentSamples';
import type {
  SpectrogramWorkerFFTParams,
  SpectrogramWorkerRenderChunksParams,
} from '../worker/createSpectrogramWorker';
import type { CanvasEntry } from './canvas-registry';
import type { ClipEntry } from './clip-registry';
import type { ViewportState } from './registrations';
import type { TrackStyle } from './track-styles';

/**
 * What a group of canvases is drawn from. `globalPixelOffset` is TIMELINE-absolute
 * (where a canvas is in the view needs scroll-pixel space), and the sample math here needs
 * CLIP-RELATIVE pixels: chunk k starts at clip pixel k * MAX_CANVAS_WIDTH by the
 * chunked-canvas layout contract. Mixing the spaces shifts the FFT range by the
 * clip's timeline position (#554).
 */
export interface GroupSource {
  /** With the part these canvases are made for. */
  readonly clip: ClipEntry;
  readonly style: TrackStyle;
  readonly viewport: ViewportState;
}

/** One FFT covers the group, every channel of it. */
export function fftRequest(
  group: readonly CanvasEntry[],
  { clip, style: { config }, viewport }: GroupSource
): SpectrogramWorkerFFTParams {
  const { offsetSamples, durationSamples, audio } = clip;
  const [{ mono, segments }] = group;
  const { paddedStart, paddedEnd } = computePaddedFftRange({
    chunks: group.map(({ chunkIndex, widthPx }) => ({ chunkIndex, widthPx })),
    fftSize: config.fftSize ?? SPECTROGRAM_DEFAULTS.fftSize,
    offsetSamples,
    durationSamples,
    samplesPerPixel: viewport.samplesPerPixel,
    bufferSampleRate: audio.sampleRate,
    contextSampleRate: viewport.sampleRate,
    segments,
  });
  return {
    clipId: audio.key,
    // The workers have it.
    channelDataArrays: [],
    config,
    sampleRate: audio.sampleRate,
    offsetSamples,
    durationSamples,
    mono,
    sampleRange: { start: paddedStart, end: paddedEnd },
  };
}

/**
 * How much work one wait for the worker may be, in the unit of `workOf`: about what 2000
 * frames of 512 points are, or 20 of 32,768.
 */
export const WORK_AT_ONCE = 10_000_000;

/** What a request costs the worker: its frames, each an FFT of n points with n log2 n steps. */
export function workOf({ config, sampleRange }: SpectrogramWorkerFFTParams): number {
  const { start, end } = sampleRange!;
  const fftSize = config.fftSize ?? SPECTROGRAM_DEFAULTS.fftSize;
  const points = fftSize * (config.zeroPaddingFactor ?? SPECTROGRAM_DEFAULTS.zeroPaddingFactor);
  return ((end - start) / (config.hopSize ?? fftSize / 4)) * points * Math.log2(points);
}

/** The draw of the canvases of one channel. */
export function drawRequest(
  canvases: readonly CanvasEntry[],
  { clip, style: { config }, viewport }: GroupSource,
  from: Pick<SpectrogramWorkerRenderChunksParams, 'cacheKey' | 'colorLUT' | 'devicePixelRatio'>
): SpectrogramWorkerRenderChunksParams {
  const [{ segments, channelIndex, heightPx }] = canvases;
  const { sampleRate } = clip.audio;
  const pixelOffsets = canvases.map((c) => c.chunkIndex * MAX_CANVAS_WIDTH);
  // The worker cannot import core, so it is given the sample of each column.
  const sampleAt =
    segments && segmentSampleAt(segments, { offsetSamples: clip.offsetSamples, sampleRate });
  return {
    ...from,
    canvasIds: canvases.map((c) => c.canvasId),
    canvasWidths: canvases.map((c) => c.widthPx),
    globalPixelOffsets: pixelOffsets,
    columnSamples:
      sampleAt &&
      canvases.map(({ widthPx }, i) =>
        Float64Array.from({ length: widthPx }, (_, x) => sampleAt(pixelOffsets[i] + x))
      ),
    canvasHeight: heightPx,
    samplesPerPixel: viewport.samplesPerPixel,
    contextSampleRate: viewport.sampleRate,
    frequencyScale: String(config.frequencyScale ?? SPECTROGRAM_DEFAULTS.frequencyScale),
    minFrequency: config.minFrequency ?? SPECTROGRAM_DEFAULTS.minFrequency,
    maxFrequency: config.maxFrequency ?? sampleRate / 2,
    gainDb: config.gainDb ?? SPECTROGRAM_DEFAULTS.gainDb,
    rangeDb: config.rangeDb ?? SPECTROGRAM_DEFAULTS.rangeDb,
    channelIndex,
  };
}
