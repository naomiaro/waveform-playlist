import type {
  ClipId,
  ClipSegment,
  ColorMapValue,
  SpectrogramConfig,
  TrackId,
} from '@waveform-playlist/core';
import type { ViewportBounds } from './viewport-classify';

export interface SpectrogramOrchestratorOptions {
  readonly workerFactory: () => Worker;
  readonly workerPoolSize?: number;
  readonly config: SpectrogramConfig;
  readonly colorMap?: ColorMapValue;
  readonly devicePixelRatio?: number;
}

/** How one track is drawn, where it is not as `setConfig` and `setColorMap` say. */
export interface SpectrogramTrackSettings {
  /** The fields it gives count for this track; the others come from the shared config. */
  readonly config?: SpectrogramConfig | null;
  readonly colorMap?: ColorMapValue | null;
}

export interface ClipRegistration {
  readonly clipId: ClipId;
  readonly trackId: TrackId;
  readonly channelData: ReadonlyArray<Float32Array>;
  readonly sampleRate: number;
  readonly durationSamples: number;
  readonly offsetSamples: number;
}

export interface CanvasRegistration {
  readonly canvasId: string;
  readonly canvas: OffscreenCanvas;
  readonly clipId: ClipId;
  readonly trackId: TrackId;
  readonly channelIndex: number;
  readonly chunkIndex: number;
  /**
   * TIMELINE-absolute pixel where this chunk starts. Layout contract: every
   * canvas of a clip must satisfy
   * `globalPixelOffset === clipOriginPx + chunkIndex * MAX_CANVAS_WIDTH` —
   * renderGroup's clip-relative sample math depends on it (#554), and
   * registerCanvas warns when a registration violates it.
   *
   * The registration is kept, and this is read again before each draw: for a
   * clip that can move, make it a getter that gives the place it has now. So
   * each canvas needs a registration object of its own.
   */
  readonly globalPixelOffset: number;
  readonly widthPx: number;
  readonly heightPx: number;
  /**
   * Set when the caller draws the clip with one channel: the FFT is then the
   * mono mix of every channel of the clip's audio, not this canvas's channel
   * alone. `<daw-editor>` sets it from core's `drawnChannelCount`. Defaults to
   * false.
   */
  readonly mono?: boolean;
  /**
   * The stretches of the clip, each drawn at a zoom of its own: a clip under a
   * tempo that changes inside it. Their positions are seconds from the clip's
   * start, their pixels the clip's, chunk 0 starting at 0. Read at
   * registration, the same for every canvas of a channel. Omitted: one zoom,
   * the viewport's `samplesPerPixel`.
   */
  readonly segments?: readonly ClipSegment[];
  /** Called once, when the worker has first drawn this canvas. */
  readonly onDrawn?: () => void;
}

/**
 * What `setViewport` is given. The object is kept, and its bounds are read again
 * before each draw: `visibleStartPx` and `visibleEndPx` can be getters for a view
 * that scrolls between two calls, which by itself is not another range. Whether a
 * call gives another range is told from the values the buffer had at the call
 * before, and from what the visible bounds of both objects give now.
 */
export interface ViewportState extends ViewportBounds {
  readonly samplesPerPixel: number;
  /**
   * The rate `samplesPerPixel` is expressed in (the editor's adapter
   * AudioContext rate). Optional: when absent, pixel-derived sample positions
   * are taken to already be in each clip's buffer rate.
   */
  readonly sampleRate?: number;
}

export const isSameScale = (a: ViewportState, b: ViewportState) =>
  a.samplesPerPixel === b.samplesPerPixel && a.sampleRate === b.sampleRate;

// Compile-time guard: any future field added to ViewportState must be added
// to the comparisons of `setViewport` or this `satisfies` check will fail.
const _VIEWPORT_STATE_FIELDS_COVERED_BY_EQUAL = {
  visibleStartPx: true,
  visibleEndPx: true,
  bufferStartPx: true,
  bufferEndPx: true,
  samplesPerPixel: true,
  sampleRate: true,
} satisfies Record<keyof ViewportState, true>;
// Mark as used so noUnusedLocals doesn't complain
void _VIEWPORT_STATE_FIELDS_COVERED_BY_EQUAL;
