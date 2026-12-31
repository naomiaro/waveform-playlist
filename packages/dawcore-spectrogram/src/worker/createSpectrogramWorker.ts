import type { SpectrogramConfig } from '@waveform-playlist/core';

/**
 * Error thrown when a spectrogram computation is aborted: its generation was
 * superseded, or its clip's audio was replaced or unregistered while it ran (#928).
 * Use `instanceof SpectrogramAbortError` instead of string matching on error messages.
 */
export class SpectrogramAbortError extends Error {
  constructor() {
    super('aborted');
    this.name = 'SpectrogramAbortError';
  }
}

export interface SpectrogramWorkerFFTParams {
  clipId: string;
  channelDataArrays: Float32Array[];
  config: SpectrogramConfig;
  sampleRate: number;
  offsetSamples: number;
  durationSamples: number;
  mono: boolean;
  sampleRange?: { start: number; end: number };
  /**
   * If set, compute only the channel at this index of the arrays the worker
   * has for the clip. A worker with one array computes that array whatever
   * this says. The pool gives each worker its one channel at index 0, or
   * (worker 0, registered audio) every channel, and its multi-channel fan-out
   * asks for index 0 (a mono request sends no filter) (#925).
   */
  channelFilter?: number;
}

export interface SpectrogramWorkerRenderChunksParams {
  cacheKey: string;
  canvasIds: string[];
  canvasWidths: number[];
  globalPixelOffsets: number[];
  /**
   * The sample of the audio file each pixel column shows, for each canvas: for a
   * clip whose pixels are of different lengths. With it, `globalPixelOffsets`
   * and `samplesPerPixel` place nothing. Omitted: one zoom.
   */
  columnSamples?: Float64Array[];
  canvasHeight: number;
  devicePixelRatio: number;
  samplesPerPixel: number;
  /** Rate samplesPerPixel is expressed in (the AudioContext rate); the worker scales it into the cached FFT's buffer rate for the pixel→frame mapping. */
  contextSampleRate?: number;
  colorLUT: Uint8Array;
  frequencyScale: string;
  minFrequency: number;
  maxFrequency: number;
  gainDb: number;
  rangeDb: number;
  channelIndex: number;
}

type ComputeResponse =
  | { id: string; type: 'cache-key'; cacheKey: string }
  | { id: string; type: 'done' }
  | { id: string; type: 'shown' }
  | { id: string; type: 'aborted' }
  | ({ id: string; type: 'channel-audio' } & ChannelAudio)
  | { id: string; type: 'error'; error: string };

/** One channel of a clip's registered audio: a copy, the receiver's to give away. */
interface ChannelAudio {
  channelData: Float32Array;
  sampleRate: number;
}

/** Union of all values that worker resolve callbacks receive. */
type PendingResolveValue = { cacheKey: string } | ChannelAudio | void;

interface PendingEntry {
  resolve: (value: PendingResolveValue) => void;
  reject: (reason: unknown) => void;
}

/** Add a pending promise entry, centralizing the single unavoidable resolve cast. */
function addPending<T>(
  map: Map<string, PendingEntry>,
  id: string,
  resolve: (value: T) => void,
  reject: (reason: unknown) => void
): void {
  map.set(id, { resolve: resolve as PendingEntry['resolve'], reject });
}

export interface SpectrogramWorkerApi {
  computeFFT(
    params: SpectrogramWorkerFFTParams,
    generation?: number
  ): Promise<{ cacheKey: string }>;
  renderChunks(params: SpectrogramWorkerRenderChunksParams, generation?: number): Promise<void>;
  /**
   * Cancel in-flight work from generations OLDER than `generation`.
   * Pass the NEW (current) generation after bumping — the worker treats work
   * as stale iff `workGeneration < latestAbortedGeneration`, so passing the
   * previous generation cancels nothing (#555).
   */
  abortGeneration(generation: number): void;
  registerCanvas(canvasId: string, canvas: OffscreenCanvas): void;
  unregisterCanvas(canvasId: string): void;
  registerAudioData(clipId: string, channelDataArrays: Float32Array[], sampleRate: number): void;
  unregisterAudioData(clipId: string): void;
  /**
   * The ids whose audio is registered now: registered and not unregistered
   * since. An id is whatever the caller registered the audio under (a clip id,
   * or a key per AudioBuffer, as the React provider uses). Empty once
   * terminated; a register after that is ignored. A new array on every call.
   * A caller that pre-registers audio asks this instead of keeping its own
   * list, which would outlive a terminated worker (#821).
   */
  registeredAudioClipIds(): string[];
  terminate(): void;
}

/** What the orchestrator asks of a worker beyond the public API. */
export interface ReportingWorkerApi extends SpectrogramWorkerApi {
  /** `onShown`: the browser has what was drawn; not called for a render that fails. */
  renderChunks(
    params: SpectrogramWorkerRenderChunksParams,
    generation?: number,
    onShown?: () => void
  ): Promise<void>;
}

/** What the pool asks of each of its workers beyond that. */
export interface PoolWorkerApi extends ReportingWorkerApi {
  /** A copy of one channel of the audio registered under the id. */
  readChannel(clipId: string, channelIndex: number): Promise<ChannelAudio>;
  /** `registerAudioData` with one channel that is handed over, not copied. */
  giveChannel(clipId: string, audio: ChannelAudio): void;
}

let idCounter = 0;

export function createReportingWorker(worker: Worker): PoolWorkerApi {
  const pending = new Map<string, PendingEntry>();
  const shownCallbacks = new Map<string, () => void>();

  // Track which clipIds have pre-registered audio data in the worker
  const registeredClipIds = new Set<string>();
  let terminated = false;

  worker.onmessage = (e: MessageEvent<ComputeResponse>) => {
    const msg = e.data;
    const onShown = shownCallbacks.get(msg.id);
    if (msg.type !== 'done') shownCallbacks.delete(msg.id);
    if (msg.type === 'shown') {
      onShown?.();
      return;
    }
    const entry = pending.get(msg.id);
    if (entry) {
      pending.delete(msg.id);
      switch (msg.type) {
        case 'error':
          entry.reject(new Error(msg.error));
          break;
        case 'aborted':
          entry.reject(new SpectrogramAbortError());
          break;
        case 'cache-key':
          entry.resolve({ cacheKey: msg.cacheKey });
          break;
        case 'channel-audio':
          entry.resolve({ channelData: msg.channelData, sampleRate: msg.sampleRate });
          break;
        case 'done':
          entry.resolve(undefined);
          break;
      }
    } else if (msg.id) {
      console.warn(`[spectrogram] Received response for unknown message ID: ${msg.id}`);
    }
  };

  worker.onerror = (e: ErrorEvent) => {
    // An uncaught error in a worker message handler fires onerror but does
    // NOT kill the worker thread — reject the operations that were pending
    // (their responses may never arrive) but keep the API usable (#558).
    console.error(
      '[dawcore-spectrogram] worker crashed with ' +
        pending.size +
        ' pending operations: ' +
        (e.message || 'unknown error')
    );
    for (const [id, entry] of pending) {
      entry.reject(new Error('Worker crashed (id=' + id + '): ' + (e.message || 'unknown error')));
    }
    pending.clear();
    shownCallbacks.clear();
  };

  worker.onmessageerror = (e: MessageEvent) => {
    console.warn(
      '[dawcore-spectrogram] worker postMessage clone failure: ' +
        (e.data ? JSON.stringify(e.data) : 'no data')
    );
  };

  /** The arrays go to the worker: the caller has none of them afterwards. */
  function transferAudio(clipId: string, channelDataArrays: Float32Array[], sampleRate: number) {
    worker.postMessage(
      { type: 'register-audio-data', clipId, channelDataArrays, sampleRate },
      channelDataArrays.map((arr) => arr.buffer)
    );
    registeredClipIds.add(clipId);
  }

  return {
    computeFFT(params: SpectrogramWorkerFFTParams, generation = 0): Promise<{ cacheKey: string }> {
      if (terminated) return Promise.reject(new Error('Worker terminated'));
      const id = String(++idCounter);

      return new Promise<{ cacheKey: string }>((resolve, reject) => {
        addPending(pending, id, resolve, reject);

        // Skip transfer if audio data is pre-registered in the worker
        const isPreRegistered = registeredClipIds.has(params.clipId);
        const transferableArrays = isPreRegistered
          ? []
          : params.channelDataArrays.map((arr) => arr.slice());
        const transferables = transferableArrays.map((arr) => arr.buffer);

        worker.postMessage(
          {
            type: 'compute-fft',
            id,
            generation,
            clipId: params.clipId,
            channelDataArrays: transferableArrays,
            config: params.config,
            sampleRate: params.sampleRate,
            offsetSamples: params.offsetSamples,
            durationSamples: params.durationSamples,
            mono: params.mono,
            ...(params.sampleRange ? { sampleRange: params.sampleRange } : {}),
            ...(params.channelFilter !== undefined ? { channelFilter: params.channelFilter } : {}),
          },
          transferables
        );
      });
    },

    renderChunks(
      params: SpectrogramWorkerRenderChunksParams,
      generation = 0,
      onShown?: () => void
    ): Promise<void> {
      if (terminated) return Promise.reject(new Error('Worker terminated'));
      const id = String(++idCounter);

      return new Promise<void>((resolve, reject) => {
        addPending(pending, id, resolve, reject);
        if (onShown) shownCallbacks.set(id, onShown);

        worker.postMessage({
          type: 'render-chunks',
          id,
          generation,
          cacheKey: params.cacheKey,
          canvasIds: params.canvasIds,
          canvasWidths: params.canvasWidths,
          globalPixelOffsets: params.globalPixelOffsets,
          ...(params.columnSamples ? { columnSamples: params.columnSamples } : {}),
          canvasHeight: params.canvasHeight,
          devicePixelRatio: params.devicePixelRatio,
          samplesPerPixel: params.samplesPerPixel,
          ...(params.contextSampleRate !== undefined
            ? { contextSampleRate: params.contextSampleRate }
            : {}),
          colorLUT: params.colorLUT,
          frequencyScale: params.frequencyScale,
          minFrequency: params.minFrequency,
          maxFrequency: params.maxFrequency,
          gainDb: params.gainDb,
          rangeDb: params.rangeDb,
          channelIndex: params.channelIndex,
          ...(onShown ? { reportsShown: true } : {}),
        });
      });
    },

    abortGeneration(generation: number): void {
      if (terminated) return;
      worker.postMessage({ type: 'abort-generation', generation });
    },

    registerCanvas(canvasId: string, canvas: OffscreenCanvas): void {
      worker.postMessage({ type: 'register-canvas', canvasId, canvas }, [canvas]);
    },

    unregisterCanvas(canvasId: string): void {
      worker.postMessage({ type: 'unregister-canvas', canvasId });
    },

    registerAudioData(clipId: string, channelDataArrays: Float32Array[], sampleRate: number): void {
      if (terminated) return;
      const copies = channelDataArrays.map((arr) => arr.slice());
      transferAudio(clipId, copies, sampleRate);
    },

    giveChannel(clipId: string, { channelData, sampleRate }: ChannelAudio): void {
      if (terminated) return;
      transferAudio(clipId, [channelData], sampleRate);
    },

    readChannel(clipId: string, channelIndex: number): Promise<ChannelAudio> {
      if (terminated) return Promise.reject(new Error('Worker terminated'));
      const id = String(++idCounter);
      return new Promise<ChannelAudio>((resolve, reject) => {
        addPending(pending, id, resolve, reject);
        worker.postMessage({ type: 'read-channel', id, clipId, channelIndex });
      });
    },

    unregisterAudioData(clipId: string): void {
      if (terminated) return;
      worker.postMessage({ type: 'unregister-audio-data', clipId });
      registeredClipIds.delete(clipId);
    },

    registeredAudioClipIds(): string[] {
      return [...registeredClipIds];
    },

    terminate() {
      terminated = true;
      registeredClipIds.clear();
      shownCallbacks.clear();
      worker.terminate();
      for (const [, entry] of pending) {
        entry.reject(new Error('Worker terminated'));
      }
      pending.clear();
    },
  };
}

/**
 * Wraps a Web Worker running `spectrogram.worker.ts` with a promise-based API.
 *
 * The caller is responsible for creating the Worker, e.g.:
 * ```ts
 * const worker = new Worker(
 *   new URL('@dawcore/spectrogram/worker/spectrogram.worker', import.meta.url),
 *   { type: 'module' }
 * );
 * const api = createSpectrogramWorker(worker);
 * ```
 */
export const createSpectrogramWorker: (worker: Worker) => SpectrogramWorkerApi =
  createReportingWorker;
