/**
 * Web Worker for off-main-thread spectrogram computation and rendering.
 *
 * Supports:
 * 1. `register-canvas` / `unregister-canvas` — manage OffscreenCanvas ownership
 * 2. `register-audio-data` / `unregister-audio-data` — pre-transfer clip audio data to avoid re-transfer on each FFT request
 * 3. `compute-fft` — FFT with LRU caching, returns cache key (no rendering)
 * 4. `render-chunks` — render specific chunks from cached FFT data
 * 5. `abort-generation` — cancel stale FFT computations cooperatively
 * 6. `read-channel` — hand back a copy of one channel of registered audio (for the pool's other workers)
 */

import type {
  SpectrogramConfig,
  SpectrogramComputeConfig,
  SpectrogramData,
} from '@waveform-playlist/core';
import { fftMagnitudeDb } from '../computation/fft';
import { getWindowFunction } from '../computation/windowFunctions';
import { getFrequencyScale, type FrequencyScaleName } from '../computation/frequencyScales';
import { bufferSamplesPerPixel } from '../computation/bufferSamplesPerPixel';
import { FRAMES_PER_YIELD, MAX_CACHED_FFTS } from '../computation/workerLimits';
import { pixelColumnToFrame, pixelRowToBin, sampleToFrame } from '../computation/renderGeometry';

// --- Canvas registry ---
interface RegisteredCanvas {
  readonly canvas: OffscreenCanvas;
  /** Null until the first draw has got it. */
  readonly context: OffscreenCanvasRenderingContext2D | null;
  /** The zoom and height it was last drawn at (`scaleOf`). */
  readonly scale?: string;
}

const canvasRegistry = new Map<string, RegisteredCanvas>();

/**
 * The canvases last released under an id, held for a while: the page can still show
 * them, until the ones that replace them are drawn (core's `SpectrogramLayers`). In
 * Firefox a canvas on the page goes blank when its OffscreenCanvas is collected here.
 */
const releasedCanvases = new Map<
  string,
  {
    canvases: readonly OffscreenCanvas[];
    /** All were drawn at this one: a draw at another lets go of them. */
    scale: string;
    timer: ReturnType<typeof setTimeout>;
  }
>();
/**
 * How many drawn canvases of an id. No rule of the page bounds this: an old
 * chunk stays until its place is covered, however many pictures come and go
 * meanwhile. Past it the oldest can go blank too early, in Firefox. In drags of
 * 400 moves to and fro it was usually below ten, 12 seen (Chromium).
 */
const RELEASED_KEPT = 10;
/** From the last release under the id: twice core's `SPECTROGRAM_DRAW_LIMIT_MS`. */
const RELEASED_KEPT_MS = 3000;

function releaseCanvas(canvasId: string): void {
  const registered = canvasRegistry.get(canvasId);
  if (!registered) return;
  canvasRegistry.delete(canvasId);
  const before = releasedCanvases.get(canvasId);
  clearTimeout(before?.timer);
  const earlier = before?.canvases ?? [];
  // One that was never drawn shows nothing the page could lose.
  const canvases = registered.scale ? [registered.canvas, ...earlier] : earlier;
  const scale = registered.scale ?? before?.scale;
  if (scale === undefined) return;
  releasedCanvases.set(canvasId, {
    canvases: canvases.slice(0, RELEASED_KEPT),
    scale,
    // Without the canvases in its closure, or it would hold them itself.
    timer: setTimeout(forgetReleased, RELEASED_KEPT_MS, canvasId),
  });
}

function forgetReleased(canvasId: string): void {
  releasedCanvases.delete(canvasId);
}

/**
 * What the page keeps an old picture for: at another zoom or height it takes the
 * old ones away at once. Not the pixel ratio, at which the React view keeps them.
 */
const scaleOf = (samplesPerPixel: number, canvasHeight: number): string =>
  `${samplesPerPixel}-${canvasHeight}`;

/** The canvas is drawn at `scale`: those released at another are on no page any more. */
function drawAt(canvasId: string, scale: string): void {
  const registered = canvasRegistry.get(canvasId);
  if (registered) canvasRegistry.set(canvasId, { ...registered, scale });
  const released = releasedCanvases.get(canvasId);
  if (!released || released.scale === scale) return;
  clearTimeout(released.timer);
  releasedCanvases.delete(canvasId);
}

/**
 * The canvas's 2d context, asked for once and kept in its registry entry, so
 * that it goes when the canvas is released or its id registered again. Firefox
 * 159 throws on the second `getContext('2d')` of a transferred canvas ("Cannot
 * update created context to different thread").
 */
function contextOf(
  canvasId: string,
  registered: RegisteredCanvas
): OffscreenCanvasRenderingContext2D | null {
  if (registered.context) return registered.context;
  const created = registered.canvas.getContext('2d');
  if (created) canvasRegistry.set(canvasId, { ...registered, context: created });
  return created;
}

// --- Audio data registry ---
// Pre-transferred audio data keyed by clipId, avoiding re-transfer on compute-fft.
const audioDataRegistry = new Map<
  string,
  { channelDataArrays: Float32Array[]; sampleRate: number }
>();

// --- FFT cache ---
// Caches raw dB spectrogram data keyed by FFT computation params.
// Display-only params (gain, range, colormap) don't affect the cache key.
// sampleOffset: the sample position where this FFT data starts (for range-limited FFT)
// Bounded to MAX_CACHED_FFTS to prevent OOM on long files with many ranges.
interface FFTCacheEntry {
  spectrograms: SpectrogramData[];
  /** File-absolute sample position where the FFT data begins (padded range start). */
  sampleOffset: number;
  /** The clip's start within its audio file — render maps pixel x to file sample clipOffsetSamples + x·spp (#554). */
  clipOffsetSamples: number;
}
const fftCache = new Map<string, FFTCacheEntry>();

function evictLRUCacheEntries(keepKey?: string) {
  while (fftCache.size >= MAX_CACHED_FFTS) {
    let deleted = false;
    for (const key of fftCache.keys()) {
      if (key !== keepKey) {
        fftCache.delete(key);
        deleted = true;
        break;
      }
    }
    if (!deleted) break; // Safety: prevent infinite loop if keepKey is the only entry
  }
}

/** Bump a cache entry to most-recently-used by re-inserting it. */
function touchCacheEntry(key: string) {
  const entry = fftCache.get(key);
  if (entry) {
    fftCache.delete(key);
    fftCache.set(key, entry);
  }
}

// --- Computations running per clip id ---
// The cache key names the request, not the audio, so an id's cache entries are
// only right for the audio the id had when they were computed (#928). Replacing
// or removing an id's audio evicts them and marks the id's running computations
// superseded: they read audio the id no longer has, and must not cache it.
interface RunningComputation {
  superseded: boolean;
}
const runningComputations = new Map<string, Set<RunningComputation>>();

function startComputation(clipId: string): RunningComputation {
  const computation: RunningComputation = { superseded: false };
  const running = runningComputations.get(clipId) ?? new Set<RunningComputation>();
  running.add(computation);
  runningComputations.set(clipId, running);
  return computation;
}

function finishComputation(clipId: string, computation: RunningComputation): void {
  const running = runningComputations.get(clipId);
  if (!running) return;
  running.delete(computation);
  if (running.size === 0) runningComputations.delete(clipId);
}

/** The id's audio is replaced or removed: drop what was computed from the old audio. */
function forgetClipAudio(clipId: string): void {
  const prefix = `${clipId}:`;
  for (const key of fftCache.keys()) {
    if (key.startsWith(prefix)) {
      fftCache.delete(key);
    }
  }
  for (const computation of runningComputations.get(clipId) ?? []) {
    computation.superseded = true;
  }
}

function generateCacheKey(params: {
  clipId: string;
  channelIndex: number;
  offsetSamples: number;
  durationSamples: number;
  clipOffsetSamples: number;
  sampleRate: number;
  compute: SpectrogramComputeConfig;
  mono: boolean;
}): string {
  const { compute: c } = params;
  return `${params.clipId}:${params.channelIndex}:${params.offsetSamples}:${params.durationSamples}:${params.clipOffsetSamples}:${params.sampleRate}:${c.fftSize ?? ''}:${c.zeroPaddingFactor ?? ''}:${c.hopSize ?? ''}:${c.windowFunction ?? ''}:${c.alpha ?? ''}:${params.mono ? 1 : 0}`;
}

// --- Message types ---

interface RegisterCanvasMessage {
  type: 'register-canvas';
  canvasId: string;
  canvas: OffscreenCanvas;
}

interface UnregisterCanvasMessage {
  type: 'unregister-canvas';
  canvasId: string;
}

interface RegisterAudioDataMessage {
  type: 'register-audio-data';
  clipId: string;
  channelDataArrays: Float32Array[];
  sampleRate: number;
}

interface UnregisterAudioDataMessage {
  type: 'unregister-audio-data';
  clipId: string;
}

/** Asks for a copy of one channel of registered audio (the pool, for another worker). */
interface ReadChannelRequest {
  type: 'read-channel';
  id: string;
  clipId: string;
  channelIndex: number;
}

interface AbortGenerationMessage {
  type: 'abort-generation';
  generation: number;
}

interface ComputeFFTRequest {
  type: 'compute-fft';
  id: string;
  generation: number;
  clipId: string;
  channelDataArrays: Float32Array[];
  config: SpectrogramConfig;
  sampleRate: number;
  offsetSamples: number;
  durationSamples: number;
  mono: boolean;
  sampleRange?: { start: number; end: number };
  /** If set, compute only this channel index (not all channels). */
  channelFilter?: number;
}

interface RenderChunksRequest {
  type: 'render-chunks';
  id: string;
  generation: number;
  cacheKey: string;
  canvasIds: string[]; // flat list of canvas IDs to render
  canvasWidths: number[]; // per-chunk CSS widths
  globalPixelOffsets: number[]; // pixel offset for each chunk
  columnSamples?: Float64Array[]; // file sample of each pixel column, per chunk
  canvasHeight: number;
  devicePixelRatio: number;
  samplesPerPixel: number;
  contextSampleRate?: number; // rate samplesPerPixel is expressed in (AudioContext rate)
  colorLUT: Uint8Array;
  frequencyScale: string;
  minFrequency: number;
  maxFrequency: number;
  gainDb: number;
  rangeDb: number;
  channelIndex: number;
  reportsShown?: boolean; // a `shown` follows the `done`
}

type WorkerMessage =
  | RegisterCanvasMessage
  | UnregisterCanvasMessage
  | ComputeFFTRequest
  | RenderChunksRequest
  | RegisterAudioDataMessage
  | UnregisterAudioDataMessage
  | ReadChannelRequest
  | AbortGenerationMessage;

type ComputeResponse =
  | { id: string; type: 'cache-key'; cacheKey: string }
  | { id: string; type: 'done' }
  | { id: string; type: 'shown' }
  | { id: string; type: 'aborted' }
  | { id: string; type: 'channel-audio'; channelData: Float32Array; sampleRate: number }
  | { id: string; type: 'error'; error: string };

// --- Generation tracking ---
// The main thread sends abort-generation messages when a new computation
// generation starts. The worker tracks the latest generation and aborts
// stale FFT computations by yielding periodically to process messages.
let latestGeneration = 0;

function isGenerationStale(generation: number): boolean {
  return generation < latestGeneration;
}

/**
 * Read after every yield, and nowhere else: messages arrive only while a
 * computation yields, so one that passes its last check can be cached. A
 * superseded one read audio that was replaced or removed while it ran (#928).
 */
function isComputationAborted(generation: number, computation: RunningComputation): boolean {
  return isGenerationStale(generation) || computation.superseded;
}

function yieldToMessageQueue(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// --- FFT computation (async with abort support) ---

async function computeFromChannelData(
  channelData: Float32Array,
  config: SpectrogramConfig,
  sampleRate: number,
  offsetSamples: number,
  durationSamples: number,
  generation: number,
  computation: RunningComputation
): Promise<SpectrogramData | null> {
  const windowSize = config.fftSize ?? 2048;
  const zeroPaddingFactor = config.zeroPaddingFactor ?? 2;
  const actualFftSize = windowSize * zeroPaddingFactor;
  const hopSize = config.hopSize ?? Math.floor(windowSize / 4);
  const windowName = config.windowFunction ?? 'hann';
  const gainDb = config.gainDb ?? 20;
  const rangeDb = config.rangeDb ?? 80;
  const alpha = config.alpha;

  const frequencyBinCount = actualFftSize >> 1;
  const totalSamples = durationSamples;

  const window = getWindowFunction(windowName, windowSize, alpha);
  const frameCount = Math.max(1, Math.floor((totalSamples - windowSize) / hopSize) + 1);
  const data = new Float32Array(frameCount * frequencyBinCount);
  const real = new Float32Array(actualFftSize);
  const dbBuf = new Float32Array(frequencyBinCount);

  for (let frame = 0; frame < frameCount; frame++) {
    // Yield periodically to process abort and audio-replacement messages
    if (frame > 0 && frame % FRAMES_PER_YIELD === 0) {
      await yieldToMessageQueue();
      if (isComputationAborted(generation, computation)) return null;
    }

    const start = offsetSamples + frame * hopSize;

    for (let i = 0; i < windowSize; i++) {
      const sampleIdx = start + i;
      real[i] = sampleIdx < channelData.length ? channelData[sampleIdx] * window[i] : 0;
    }
    for (let i = windowSize; i < actualFftSize; i++) {
      real[i] = 0;
    }

    fftMagnitudeDb(real, dbBuf);
    data.set(dbBuf, frame * frequencyBinCount);
  }

  return {
    fftSize: actualFftSize,
    windowSize,
    frequencyBinCount,
    sampleRate,
    hopSize,
    frameCount,
    data,
    gainDb,
    rangeDb,
  };
}

async function computeMonoFromChannels(
  channels: Float32Array[],
  config: SpectrogramConfig,
  sampleRate: number,
  offsetSamples: number,
  durationSamples: number,
  generation: number,
  computation: RunningComputation
): Promise<SpectrogramData | null> {
  if (channels.length === 1) {
    return computeFromChannelData(
      channels[0],
      config,
      sampleRate,
      offsetSamples,
      durationSamples,
      generation,
      computation
    );
  }

  const windowSize = config.fftSize ?? 2048;
  const zeroPaddingFactor = config.zeroPaddingFactor ?? 2;
  const actualFftSize = windowSize * zeroPaddingFactor;
  const hopSize = config.hopSize ?? Math.floor(windowSize / 4);
  const windowName = config.windowFunction ?? 'hann';
  const gainDb = config.gainDb ?? 20;
  const rangeDb = config.rangeDb ?? 80;
  const alpha = config.alpha;

  const frequencyBinCount = actualFftSize >> 1;
  const numChannels = channels.length;

  const window = getWindowFunction(windowName, windowSize, alpha);
  const frameCount = Math.max(1, Math.floor((durationSamples - windowSize) / hopSize) + 1);
  const data = new Float32Array(frameCount * frequencyBinCount);
  const real = new Float32Array(actualFftSize);
  const dbBuf = new Float32Array(frequencyBinCount);

  for (let frame = 0; frame < frameCount; frame++) {
    // Yield periodically to process abort and audio-replacement messages
    if (frame > 0 && frame % FRAMES_PER_YIELD === 0) {
      await yieldToMessageQueue();
      if (isComputationAborted(generation, computation)) return null;
    }

    const start = offsetSamples + frame * hopSize;

    for (let i = 0; i < windowSize; i++) {
      const sampleIdx = start + i;
      let sum = 0;
      for (let ch = 0; ch < numChannels; ch++) {
        sum += sampleIdx < channels[ch].length ? channels[ch][sampleIdx] : 0;
      }
      real[i] = (sum / numChannels) * window[i];
    }
    for (let i = windowSize; i < actualFftSize; i++) {
      real[i] = 0;
    }

    fftMagnitudeDb(real, dbBuf);
    data.set(dbBuf, frame * frequencyBinCount);
  }

  return {
    fftSize: actualFftSize,
    windowSize,
    frequencyBinCount,
    sampleRate,
    hopSize,
    frameCount,
    data,
    gainDb,
    rangeDb,
  };
}

// --- Rendering ---

interface RenderJob {
  canvasIds: string[];
  /** Per-chunk CSS widths, parallel to canvasIds. */
  canvasWidths: number[];
  /** Clip-relative pixel offset per chunk; omitted → widths accumulate. */
  globalPixelOffsets?: number[];
  /** File sample of each pixel column, per chunk; omitted → one zoom, `samplesPerPixel`. */
  columnSamples?: Float64Array[];
  canvasHeight: number;
  devicePixelRatio: number;
  samplesPerPixel: number;
  /** Rate samplesPerPixel is expressed in (the AudioContext rate); scaled into the FFT data's rate when set. */
  contextSampleRate?: number;
  colorLUT: Uint8Array;
  scaleFn: (f: number, minF: number, maxF: number) => number;
  minFrequency: number;
  maxFrequency: number;
  isLinear: boolean;
  gainDb?: number;
  rangeDb?: number;
  /** File-absolute sample where the cached FFT data begins (padded range start). */
  fftStartSample: number;
  /** The clip's start within its audio file — pixel x shows file sample clipOffsetSamples + x·spp (#554). */
  clipOffsetSamples: number;
}

function renderSpectrogramToCanvas(specData: SpectrogramData, job: RenderJob): void {
  const {
    canvasIds,
    canvasWidths,
    canvasHeight,
    devicePixelRatio,
    samplesPerPixel,
    colorLUT,
    scaleFn,
    minFrequency,
    maxFrequency,
    isLinear,
    globalPixelOffsets,
    columnSamples,
    fftStartSample,
    clipOffsetSamples,
    contextSampleRate,
  } = job;
  const { frequencyBinCount, frameCount, hopSize, sampleRate } = specData;
  // samplesPerPixel is in context-rate samples; pixel columns map to file
  // samples at the FFT data's rate, so scale when the two rates differ.
  const effectiveSamplesPerPixel = bufferSamplesPerPixel(
    samplesPerPixel,
    sampleRate,
    contextSampleRate
  );
  const gainDb = job.gainDb ?? specData.gainDb;
  const rawRangeDb = job.rangeDb ?? specData.rangeDb;
  const rangeDb = rawRangeDb === 0 ? 1 : rawRangeDb;

  // Sanitize the frequency band. Config reaches the worker unvalidated; a NaN
  // minFrequency would flow through pixelRowToBin into Int32Array's NaN→0
  // coercion and smear bin 0 across the whole canvas, and an inverted band
  // would flip the axis silently.
  const nyquist = sampleRate / 2;
  let minF = Number.isFinite(minFrequency) && minFrequency >= 0 ? minFrequency : 0;
  let maxF =
    Number.isFinite(maxFrequency) && maxFrequency > 0 ? Math.min(maxFrequency, nyquist) : nyquist;
  if (minF >= maxF) {
    console.warn(
      '[spectrogram-worker] invalid frequency band ' +
        minFrequency +
        '..' +
        maxFrequency +
        ' Hz — falling back to 0..' +
        nyquist
    );
    minF = 0;
    maxF = nyquist;
  }

  let accumulatedOffset = 0;

  // Row → bin depends only on y, never on x, and all chunks in one call share
  // canvasHeight — compute the mapping once instead of per pixel column.
  const rowBins = new Int32Array(canvasHeight);
  for (let y = 0; y < canvasHeight; y++) {
    rowBins[y] = pixelRowToBin({
      normalizedY: 1 - y / canvasHeight,
      frequencyBinCount,
      sampleRate,
      minFrequency: minF,
      maxFrequency: maxF,
      scaleFn,
      isLinear,
    });
  }

  const scale = scaleOf(samplesPerPixel, canvasHeight);
  for (let chunkIdx = 0; chunkIdx < canvasIds.length; chunkIdx++) {
    const canvasId = canvasIds[chunkIdx];
    const registered = canvasRegistry.get(canvasId);
    if (!registered) {
      console.warn(`[spectrogram-worker] Canvas "${canvasId}" not found in registry`);
      if (!globalPixelOffsets) accumulatedOffset += canvasWidths[chunkIdx];
      continue;
    }

    const offscreen = registered.canvas;
    const canvasWidth = canvasWidths[chunkIdx];
    const globalPixelOffset = globalPixelOffsets ? globalPixelOffsets[chunkIdx] : accumulatedOffset;

    // Set physical canvas size for DPR. A canvas size is a whole number and a
    // fraction is truncated (1 × 1.5 became 1), so it is rounded (#998).
    offscreen.width = Math.round(canvasWidth * devicePixelRatio);
    offscreen.height = Math.round(canvasHeight * devicePixelRatio);

    const ctx = contextOf(canvasId, registered);
    if (!ctx) {
      console.warn(`[spectrogram-worker] getContext('2d') returned null for canvas "${canvasId}"`);
      if (!globalPixelOffsets) accumulatedOffset += canvasWidth;
      continue;
    }
    drawAt(canvasId, scale);

    ctx.resetTransform();
    ctx.clearRect(0, 0, offscreen.width, offscreen.height);
    ctx.imageSmoothingEnabled = false;

    // Create ImageData at CSS pixel size
    const imgData = ctx.createImageData(canvasWidth, canvasHeight);
    const pixels = imgData.data;

    const samples = columnSamples?.[chunkIdx];
    for (let x = 0; x < canvasWidth; x++) {
      const frame = samples
        ? sampleToFrame(samples[x], { fftStartSample, hopSize })
        : pixelColumnToFrame({
            pixelX: globalPixelOffset + x,
            samplesPerPixel: effectiveSamplesPerPixel,
            clipOffsetSamples,
            fftStartSample,
            hopSize,
          });

      if (frame < 0 || frame >= frameCount) continue;

      const frameOffset = frame * frequencyBinCount;

      for (let y = 0; y < canvasHeight; y++) {
        const bin = rowBins[y];
        if (bin < 0 || bin >= frequencyBinCount) continue;

        const db = specData.data[frameOffset + bin];
        const normalized = Math.max(0, Math.min(1, (db + rangeDb + gainDb) / rangeDb));

        const colorIdx = Math.floor(normalized * 255);
        const pixelIdx = (y * canvasWidth + x) * 4;
        pixels[pixelIdx] = colorLUT[colorIdx * 3];
        pixels[pixelIdx + 1] = colorLUT[colorIdx * 3 + 1];
        pixels[pixelIdx + 2] = colorLUT[colorIdx * 3 + 2];
        pixels[pixelIdx + 3] = 255;
      }
    }

    // Put image data and scale up for DPR
    if (devicePixelRatio === 1) {
      ctx.putImageData(imgData, 0, 0);
    } else {
      // Render at CSS size to a temporary OffscreenCanvas, then scale up
      const tmpCanvas = new OffscreenCanvas(canvasWidth, canvasHeight);
      const tmpCtx = tmpCanvas.getContext('2d');
      if (!tmpCtx) {
        console.warn(
          `[spectrogram-worker] getContext('2d') failed for DPR scaling of "${canvasIds[chunkIdx]}"`
        );
        continue;
      }
      tmpCtx.putImageData(imgData, 0, 0);

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmpCanvas, 0, 0, offscreen.width, offscreen.height);
    }

    if (!globalPixelOffsets) accumulatedOffset += canvasWidth;
  }
}

// --- read-channel handler ---

function handleReadChannel({ id, clipId, channelIndex }: ReadChannelRequest): void {
  const worker = self as unknown as Worker;
  try {
    const registered = audioDataRegistry.get(clipId);
    const channel = registered?.channelDataArrays[channelIndex];
    if (!registered || !channel) {
      throw new Error('no audio registered for channel ' + channelIndex + ' of "' + clipId + '"');
    }
    const channelData = channel.slice();
    const response: ComputeResponse = {
      id,
      type: 'channel-audio',
      channelData,
      sampleRate: registered.sampleRate,
    };
    worker.postMessage(response, [channelData.buffer]);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const response: ComputeResponse = { id, type: 'error', error };
    worker.postMessage(response);
  }
}

// --- Async compute-fft handler ---

async function handleComputeFFT(msg: ComputeFFTRequest): Promise<void> {
  const {
    id,
    generation,
    clipId,
    config,
    sampleRate: msgSampleRate,
    offsetSamples,
    durationSamples,
    mono,
    sampleRange,
    channelFilter,
  } = msg;

  // Use pre-registered audio data if available, otherwise use message payload
  const registered = audioDataRegistry.get(clipId);
  const channelDataArrays =
    registered && msg.channelDataArrays.length === 0
      ? registered.channelDataArrays
      : msg.channelDataArrays;
  const sampleRate =
    registered && msg.channelDataArrays.length === 0 ? registered.sampleRate : msgSampleRate;

  if (channelDataArrays.length === 0) {
    // Without this guard the mono path divides by zero channels and caches an
    // all-NaN spectrogram as a success (#558).
    const response: ComputeResponse = {
      id,
      type: 'error',
      error:
        'no channel data for clip "' +
        clipId +
        '" — pass channelDataArrays or register-audio-data the clip first',
    };
    (self as unknown as Worker).postMessage(response);
    return;
  }

  const fftSize = config.fftSize ?? 2048;
  const zeroPaddingFactor = config.zeroPaddingFactor ?? 2;
  const hopSize = config.hopSize ?? Math.floor(fftSize / 4);
  const windowFunction = config.windowFunction ?? 'hann';

  // Use sampleRange if provided (visible-range-first optimization)
  const effectiveOffset = sampleRange ? sampleRange.start : offsetSamples;
  const effectiveDuration = sampleRange ? sampleRange.end - sampleRange.start : durationSamples;

  const cacheKey = generateCacheKey({
    clipId,
    channelIndex: 0,
    offsetSamples: effectiveOffset,
    durationSamples: effectiveDuration,
    clipOffsetSamples: offsetSamples,
    sampleRate,
    compute: { fftSize, zeroPaddingFactor, hopSize, windowFunction, alpha: config.alpha },
    mono,
  });

  if (!fftCache.has(cacheKey)) {
    // Evict oldest cache entries if at capacity
    evictLRUCacheEntries(cacheKey);

    const computation = startComputation(clipId);
    try {
      const spectrograms: SpectrogramData[] = [];
      if (mono || channelDataArrays.length === 1) {
        const result = await computeMonoFromChannels(
          channelDataArrays,
          config,
          sampleRate,
          effectiveOffset,
          effectiveDuration,
          generation,
          computation
        );
        if (result === null) {
          const response: ComputeResponse = { id, type: 'aborted' };
          (self as unknown as Worker).postMessage(response);
          return;
        }
        spectrograms.push(result);
      } else if (channelFilter !== undefined) {
        // Pool mode: compute only the requested channel
        const channelData = channelDataArrays[channelFilter];
        if (!channelData) {
          const response: ComputeResponse = {
            id,
            type: 'error',
            error: `channelFilter ${channelFilter} out of range (${channelDataArrays.length} channels)`,
          };
          (self as unknown as Worker).postMessage(response);
          return;
        }
        const result = await computeFromChannelData(
          channelData,
          config,
          sampleRate,
          effectiveOffset,
          effectiveDuration,
          generation,
          computation
        );
        if (result === null) {
          const response: ComputeResponse = { id, type: 'aborted' };
          (self as unknown as Worker).postMessage(response);
          return;
        }
        spectrograms.push(result);
      } else {
        for (const channelData of channelDataArrays) {
          const result = await computeFromChannelData(
            channelData,
            config,
            sampleRate,
            effectiveOffset,
            effectiveDuration,
            generation,
            computation
          );
          if (result === null) {
            const response: ComputeResponse = { id, type: 'aborted' };
            (self as unknown as Worker).postMessage(response);
            return;
          }
          spectrograms.push(result);
        }
      }
      fftCache.set(cacheKey, {
        spectrograms,
        sampleOffset: effectiveOffset,
        clipOffsetSamples: offsetSamples,
      });
    } finally {
      finishComputation(clipId, computation);
    }
  } else {
    // Bump to most-recently-used so scroll-back patterns keep hot entries alive
    touchCacheEntry(cacheKey);
  }

  const response: ComputeResponse = { id, type: 'cache-key', cacheKey };
  (self as unknown as Worker).postMessage(response);
}

/**
 * Calls back once what was drawn has gone to the browser's compositor. A canvas
 * goes there at the end of a frame of this worker, which waits while another
 * computation runs: a page told before it could take the old picture away and
 * show black for a frame. A worker without frames calls back at once.
 */
function afterHandover(callback: () => void): void {
  if (typeof requestAnimationFrame !== 'function') callback();
  else requestAnimationFrame(() => requestAnimationFrame(callback));
}

// --- Message handler ---

self.onmessage = (e: MessageEvent<WorkerMessage>) => {
  const msg = e.data;

  // Register canvas
  if (msg.type === 'register-canvas') {
    try {
      releaseCanvas(msg.canvasId);
      canvasRegistry.set(msg.canvasId, { canvas: msg.canvas, context: null });
    } catch (err) {
      console.warn(
        '[spectrogram-worker] register-canvas failed: ' +
          (err instanceof Error ? err.message : String(err))
      );
    }
    return;
  }

  // Unregister canvas
  if (msg.type === 'unregister-canvas') {
    try {
      releaseCanvas(msg.canvasId);
    } catch (err) {
      console.warn(
        '[spectrogram-worker] unregister-canvas failed: ' +
          (err instanceof Error ? err.message : String(err))
      );
    }
    return;
  }

  // Register audio data for a clip (pre-transfer). New audio under an id that
  // has audio replaces it: what was computed from the old audio goes (#928).
  if (msg.type === 'register-audio-data') {
    try {
      forgetClipAudio(msg.clipId);
      audioDataRegistry.set(msg.clipId, {
        channelDataArrays: msg.channelDataArrays,
        sampleRate: msg.sampleRate,
      });
    } catch (err) {
      console.warn(
        '[spectrogram-worker] register-audio-data failed: ' +
          (err instanceof Error ? err.message : String(err))
      );
    }
    return;
  }

  // Unregister audio data for a clip + evict related FFT cache entries
  if (msg.type === 'unregister-audio-data') {
    try {
      audioDataRegistry.delete(msg.clipId);
      forgetClipAudio(msg.clipId);
    } catch (err) {
      console.warn(
        '[spectrogram-worker] unregister-audio-data failed: ' +
          (err instanceof Error ? err.message : String(err))
      );
    }
    return;
  }

  if (msg.type === 'read-channel') {
    handleReadChannel(msg);
    return;
  }

  // Abort stale generation — updates latestGeneration so in-flight async
  // FFT computations will detect staleness and bail out at their next yield point.
  if (msg.type === 'abort-generation') {
    latestGeneration = Math.max(latestGeneration, msg.generation);
    return;
  }

  // Compute FFT only (with caching), return cache key
  if (msg.type === 'compute-fft') {
    const { id, generation } = msg;

    // Check staleness immediately before starting any work
    if (isGenerationStale(generation)) {
      const response: ComputeResponse = { id, type: 'aborted' };
      (self as unknown as Worker).postMessage(response);
      return;
    }

    handleComputeFFT(msg).catch((err) => {
      const errorMsg = err instanceof Error ? `${err.message}\n${err.stack}` : String(err);
      const response: ComputeResponse = { id, type: 'error', error: errorMsg };
      (self as unknown as Worker).postMessage(response);
    });
    return;
  }

  // Render specific chunks from cached FFT data
  if (msg.type === 'render-chunks') {
    const { id, generation } = msg;

    // Skip rendering if this request belongs to a stale generation
    if (isGenerationStale(generation)) {
      const response: ComputeResponse = { id, type: 'aborted' };
      (self as unknown as Worker).postMessage(response);
      return;
    }

    try {
      const {
        cacheKey,
        canvasIds,
        canvasWidths,
        globalPixelOffsets,
        columnSamples,
        canvasHeight,
        devicePixelRatio,
        samplesPerPixel,
        contextSampleRate,
        colorLUT,
        frequencyScale,
        minFrequency,
        maxFrequency,
        gainDb,
        rangeDb,
        channelIndex,
      } = msg;

      const cacheEntry = fftCache.get(cacheKey);
      if (!cacheEntry) {
        const response: ComputeResponse = {
          id,
          type: 'error',
          error: `cache-miss: key "${cacheKey}" not found (cache has ${fftCache.size} entries)`,
        };
        (self as unknown as Worker).postMessage(response);
        return;
      }
      if (channelIndex >= cacheEntry.spectrograms.length) {
        const response: ComputeResponse = {
          id,
          type: 'error',
          error: `cache-miss: channelIndex ${channelIndex} out of range (${cacheEntry.spectrograms.length} channels cached)`,
        };
        (self as unknown as Worker).postMessage(response);
        return;
      }

      const scaleFn = getFrequencyScale((frequencyScale ?? 'mel') as FrequencyScaleName);

      renderSpectrogramToCanvas(cacheEntry.spectrograms[channelIndex], {
        canvasIds,
        canvasWidths,
        globalPixelOffsets,
        columnSamples,
        canvasHeight,
        devicePixelRatio,
        samplesPerPixel,
        contextSampleRate,
        colorLUT,
        scaleFn,
        minFrequency,
        maxFrequency,
        isLinear: frequencyScale === 'linear',
        gainDb,
        rangeDb,
        fftStartSample: cacheEntry.sampleOffset,
        clipOffsetSamples: cacheEntry.clipOffsetSamples,
      });

      const response: ComputeResponse = { id, type: 'done' };
      (self as unknown as Worker).postMessage(response);
      if (msg.reportsShown) {
        afterHandover(() => {
          const shown: ComputeResponse = { id, type: 'shown' };
          (self as unknown as Worker).postMessage(shown);
        });
      }
    } catch (err) {
      const response: ComputeResponse = { id, type: 'error', error: String(err) };
      (self as unknown as Worker).postMessage(response);
    }
    return;
  }

  // Unknown message type
  console.warn(`[spectrogram-worker] Unknown message type: ${(msg as { type?: string }).type}`);
};
