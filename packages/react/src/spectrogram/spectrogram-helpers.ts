import {
  MAX_CANVAS_WIDTH,
  VIEWPORT_OVERSCAN,
  calculateViewportBounds,
  initialViewportWidth,
  parseSpectrogramCanvasId,
  type SpectrogramConfig,
  type ColorMapValue,
  type RenderMode,
  type ClipSegment,
  type SpectrogramCanvasRegistration,
} from '@waveform-playlist/core';
import {
  classifyViewport,
  computePaddedFftRange,
  groupContiguousChunks,
} from '@dawcore/spectrogram';

/**
 * Pure, side-effect-free helpers extracted from `SpectrogramProvider`.
 *
 * These cover the geometry/key logic that the provider's worker-orchestration
 * effect depends on (chunk classification, FFT sample ranges, contiguous
 * grouping, config-change detection). Keeping them DOM-free makes them unit
 * testable in a Node environment — the provider supplies the imperative shell
 * (refs, worker calls, React state) around this functional core.
 */

/** A channel's registered canvas chunks: parallel arrays of IDs and pixel widths. */
export interface ChannelChunkInfo {
  canvasIds: string[];
  canvasWidths: number[];
}

export const infoOf = (
  canvases: readonly Pick<SpectrogramCanvasRegistration, 'canvasId' | 'widthPx'>[]
): ChannelChunkInfo => ({
  canvasIds: canvases.map(({ canvasId }) => canvasId),
  canvasWidths: canvases.map(({ widthPx }) => widthPx),
});

/** Chunk indices grouped by their relationship to the current scroll viewport. */
export interface ChunkTiers {
  /** Chunks intersecting the exact viewport — fast first paint. */
  viewportIndices: number[];
  /** Chunks within the 1.5× overscan buffer but outside the viewport. */
  bufferIndices: number[];
  /** Chunks outside the buffer — rendered in background batches. */
  remainingIndices: number[];
}

/** Scroll-container metrics needed to classify chunks. `null` ⇒ no container yet. */
export interface ViewportMetrics {
  scrollLeft: number;
  viewportWidth: number;
}

/**
 * Extract the chunk number from a canvas ID like `"clipId-ch0-chunk5"` → `5`.
 * Delegates to the canonical `parseSpectrogramCanvasId`; warns and returns `0`
 * when the ID doesn't match the `${clipId}-ch${channelIndex}-chunk${n}` format.
 */
export function extractChunkNumber(canvasId: string): number {
  const parsed = parseSpectrogramCanvasId(canvasId);
  if (!parsed) {
    console.warn(`[spectrogram] Unexpected canvas ID format: ${canvasId}`);
    return 0;
  }
  return parsed.chunkIndex;
}

/**
 * The key a view's canvases are kept under: its number, or 0 for canvases
 * registered without one (a single view, or a view that passes no number).
 */
export function viewKey(viewNumber: number | undefined): number {
  return viewNumber ?? 0;
}

/**
 * Split indices into contiguous groups based on their chunk numbers, e.g.
 * indices mapping to chunks `[0,1,4,5]` → `[[0,1],[4,5]]`. Prevents computing an
 * FFT range that spans the gap between non-adjacent chunks. In the order of the
 * chunks, whatever order they registered in (a scroll back registers earlier
 * ones later).
 */
export function groupContiguousIndices(
  channelInfo: { canvasIds: string[] },
  indices: number[]
): number[][] {
  const chunks = indices.map((index) => ({
    index,
    chunkIndex: extractChunkNumber(channelInfo.canvasIds[index]),
  }));
  return groupContiguousChunks(chunks).map((group) => group.map(({ index }) => index));
}

/**
 * Classify a channel's chunks into viewport / buffer / remaining tiers, by the
 * rule of both editors (`classifyViewport` of @dawcore/spectrogram).
 *
 * The buffer uses core's `VIEWPORT_OVERSCAN` (1.5 viewport widths) to match
 * `useVisibleChunkIndices` in ScrollViewport, so FFT covers every mounted
 * canvas. When `viewport` is `null` (no scroll container yet), the viewport is
 * the initial one, as the rulers read it: scrolled to 0 and core's
 * `initialViewportWidth()` wide, so the viewport, buffer and remaining tiers
 * all apply.
 */
export function classifyChunkTiers(
  channelInfo: ChannelChunkInfo,
  clipPixelOffset = 0,
  viewport: ViewportMetrics | null
): ChunkTiers {
  const scrollLeft = viewport?.scrollLeft ?? 0;
  const viewportWidth = viewport?.viewportWidth ?? initialViewportWidth();
  const { visibleStart: bufferStart, visibleEnd: bufferEnd } = calculateViewportBounds(
    scrollLeft,
    viewportWidth,
    VIEWPORT_OVERSCAN
  );

  const chunks = channelInfo.canvasIds.map((canvasId, index) => ({
    index,
    canvasId,
    globalPixelOffset: extractChunkNumber(canvasId) * MAX_CANVAS_WIDTH + clipPixelOffset,
    widthPx: channelInfo.canvasWidths[index],
  }));
  const tiers = classifyViewport(chunks, {
    visibleStartPx: scrollLeft,
    visibleEndPx: scrollLeft + viewportWidth,
    bufferStartPx: bufferStart,
    bufferEndPx: bufferEnd,
  });
  const indicesOf = (tier: typeof chunks) => tier.map(({ index }) => index);
  return {
    viewportIndices: indicesOf(tiers.viewport),
    bufferIndices: indicesOf(tiers.buffer),
    remainingIndices: indicesOf(tiers.remaining),
  };
}

export interface ChunkSampleRangeParams {
  channelInfo: { canvasIds: string[]; canvasWidths: number[] };
  indices: readonly number[];
  /** FFT window size (samples) used to pad the range against edge artifacts. */
  fftSize: number;
  offsetSamples: number;
  durationSamples: number;
  samplesPerPixel: number;
  /** Rate of the clip's audio buffer, when it differs from the context rate. */
  bufferSampleRate?: number;
  /** Rate samplesPerPixel is expressed in (the provider's rate). */
  contextSampleRate?: number;
  /** The clip's stretches where its pixels differ in length, in samples of the buffer. */
  segments?: readonly ClipSegment[];
}

/**
 * Compute the (window-padded, clip-clamped) sample range covered by a set of
 * chunk indices. Computing per-batch ranges on demand avoids allocating one
 * giant FFT array for a full clip (which OOMs on 1hr+ files).
 */
export function computeChunkSampleRange({
  channelInfo,
  indices,
  fftSize,
  offsetSamples,
  durationSamples,
  samplesPerPixel,
  bufferSampleRate,
  contextSampleRate,
  segments,
}: ChunkSampleRangeParams): { paddedStart: number; paddedEnd: number } {
  return computePaddedFftRange({
    chunks: indices.map((i) => ({
      chunkIndex: extractChunkNumber(channelInfo.canvasIds[i]),
      widthPx: channelInfo.canvasWidths[i],
    })),
    fftSize,
    offsetSamples,
    durationSamples,
    samplesPerPixel,
    // `segments` count samples here, where `computePaddedFftRange` takes seconds.
    bufferSampleRate: segments ? 1 : bufferSampleRate,
    contextSampleRate,
    segments,
  });
}

/** Resolve a track's effective render mode: the track's own, else `'waveform'`. */
export function resolveRenderMode(trackRenderMode: RenderMode | undefined): RenderMode {
  return trackRenderMode ?? 'waveform';
}

/**
 * Stable string key for a track's full spectrogram appearance (mode + config +
 * color map + mono). A change means the rendered output must be recomputed.
 */
export function buildConfigKey(params: {
  mode: RenderMode;
  cfg: SpectrogramConfig | undefined;
  cm: ColorMapValue | undefined;
  mono: boolean;
}): string {
  const { mode, cfg, cm, mono } = params;
  return JSON.stringify({ mode, cfg, cm, mono });
}

/**
 * The range to draw a canvas for: what it registered with (the view may draw a
 * clip the tracks do not have yet, a trim being dragged), field by field, else
 * the clip's own.
 */
export function resolveClipRange(
  clip: { offsetSamples: number; durationSamples: number },
  registered: Pick<SpectrogramCanvasRegistration, 'offsetSamples' | 'durationSamples' | 'segments'>
): { offsetSamples: number; durationSamples: number; segments?: readonly ClipSegment[] } {
  return {
    offsetSamples: registered.offsetSamples ?? clip.offsetSamples,
    durationSamples: registered.durationSamples ?? clip.durationSamples,
    segments: registered.segments,
  };
}
