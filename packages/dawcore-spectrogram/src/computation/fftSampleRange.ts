import { bufferSamplesPerPixel } from './bufferSamplesPerPixel';
import { segmentSampleAt } from './segmentSamples';
import { MAX_CANVAS_WIDTH, type ClipSegment } from '@waveform-playlist/core';

/**
 * Pure math for the window-padded, clip-clamped sample range covered by a set of
 * render chunks.
 *
 * Shared by `SpectrogramOrchestrator.renderGroupOnce` and the React
 * `computeChunkSampleRange` so both FFT pipelines compute the *same* range for the
 * same chunks — a padding/clamping change to one used to silently diverge the two
 * (the #554 drift class, with no cross-package test to catch it).
 *
 * Computing per-batch ranges on demand avoids allocating one giant FFT array for a
 * full clip (which OOMs on 1hr+ files). The range is padded by one FFT window on
 * each side to avoid edge artifacts, clamped to the clip's sample bounds.
 */
export interface PaddedFftRangeParams {
  /** Chunks in the render group: clip-relative chunk index + rendered pixel width. */
  chunks: Array<{ chunkIndex: number; widthPx: number }>;
  /** FFT window size (samples) used to pad the range against edge artifacts. */
  fftSize: number;
  /** The clip's start position within its audio file (AudioClip.offsetSamples). */
  offsetSamples: number;
  /** The clip's duration (samples). */
  durationSamples: number;
  samplesPerPixel: number;
  /** Rate of the clip's audio buffer, when it differs from the context rate. */
  bufferSampleRate?: number;
  /** Rate samplesPerPixel is expressed in (the AudioContext rate). */
  contextSampleRate?: number;
  /**
   * The stretches of a clip under a changing tempo, each drawn at a zoom of its
   * own; `samplesPerPixel` is not read then. Their positions are seconds from the
   * clip's start, turned into samples at `bufferSampleRate`, or without it at
   * `contextSampleRate`; with neither the call throws.
   */
  segments?: readonly ClipSegment[];
}

/** The sample of the audio file at a pixel of the clip. */
function sampleAtPixel(params: PaddedFftRangeParams): (pixel: number) => number {
  const { segments, offsetSamples, samplesPerPixel, bufferSampleRate, contextSampleRate } = params;
  if (!segments) {
    const zoom = bufferSamplesPerPixel(samplesPerPixel, bufferSampleRate, contextSampleRate);
    return (pixel) => offsetSamples + pixel * zoom;
  }
  const sampleRate = bufferSampleRate ?? contextSampleRate;
  if (sampleRate === undefined) {
    throw new Error(
      '[dawcore-spectrogram] computePaddedFftRange: segments are in seconds, so they need bufferSampleRate (or contextSampleRate)'
    );
  }
  return segmentSampleAt(segments, { offsetSamples, sampleRate });
}

export function computePaddedFftRange(params: PaddedFftRangeParams): {
  paddedStart: number;
  paddedEnd: number;
} {
  const { chunks, fftSize, offsetSamples, durationSamples } = params;
  const sampleAt = sampleAtPixel(params);
  // Clip-relative pixels: chunk k starts at clip pixel k * MAX_CANVAS_WIDTH by the
  // chunked-canvas layout contract. `endPx` uses each chunk's own right edge so a
  // narrower last chunk (the only chunk that can be < MAX_CANVAS_WIDTH) is honored.
  const startPx = Math.min(...chunks.map((c) => c.chunkIndex * MAX_CANVAS_WIDTH));
  const endPx = Math.max(...chunks.map((c) => c.chunkIndex * MAX_CANVAS_WIDTH + c.widthPx));

  const startSample = Math.floor(sampleAt(startPx));
  const endSample = Math.min(offsetSamples + durationSamples, Math.ceil(sampleAt(endPx)));

  const paddedStart = Math.max(offsetSamples, startSample - fftSize);
  const paddedEnd = Math.min(offsetSamples + durationSamples, endSample + fftSize);

  return { paddedStart, paddedEnd };
}
