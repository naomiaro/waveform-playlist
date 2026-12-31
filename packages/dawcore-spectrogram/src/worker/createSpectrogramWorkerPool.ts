import { parseSpectrogramCanvasId, shownValue } from '@waveform-playlist/core';
import {
  createReportingWorker,
  type ReportingWorkerApi,
  SpectrogramAbortError,
  type SpectrogramWorkerApi,
  type SpectrogramWorkerFFTParams,
  type SpectrogramWorkerRenderChunksParams,
} from './createSpectrogramWorker';

/**
 * Parse the channel index from a canvas ID like "clipId-ch0-chunk5" → 0.
 * Delegates to the canonical `parseSpectrogramCanvasId` (anchored to the trailing
 * `-ch{N}-chunk{M}` segment so clip IDs containing a `-ch{N}-` substring don't
 * misroute); falls back to worker 0 with a warning when the ID doesn't match.
 */
function parseChannelFromCanvasId(canvasId: string): number {
  const parsed = parseSpectrogramCanvasId(canvasId);
  if (!parsed) {
    console.warn(
      '[dawcore-spectrogram] canvas ID missing -ch{N}-chunk{M} suffix, routing to worker 0: ' +
        canvasId
    );
    return 0;
  }
  return parsed.channelIndex;
}

/**
 * Creates a pool of spectrogram workers that parallelize FFT computation
 * across channels. Each worker handles exactly one channel, so stereo
 * audio computes ch0 and ch1 FFTs in parallel (~1.5s instead of ~2.9s).
 *
 * The pool exposes the same `SpectrogramWorkerApi` interface, so it's
 * a drop-in replacement for a single worker in SpectrogramProvider.
 *
 * Each worker is given only the audio it can be asked to compute (#925, #1031):
 * worker 0 holds every channel of a registered clip (it serves both channel 0
 * and the mono mix), while worker k ≥ 1 receives channel k alone, at index 0
 * (`channelsForWorker`), lazily on the first non-mono `computeFFT` for that
 * clip so mono-only workloads never copy or retain channel k on worker k.
 * Registrations are kept for replay into both existing and lazily-created
 * workers. Canvases are routed to the worker for their channel. A multi-channel
 * computeFFT fans out one channel per worker, each asked for index 0; audio
 * sent with the request is cut to that one channel (`payloadForChannel`).
 *
 * The one-channel-per-worker invariant is load-bearing: the worker's FFT
 * cache key is channel-agnostic (each worker stores its channel at index 0
 * under the same key string), so routing two channels to one worker would
 * silently render the wrong channel's data (#556). When audio has more
 * channels than the pool, the pool GROWS to one worker per channel instead
 * of capping the fan-out.
 */
/**
 * Default pool size: 2 workers (one per channel for stereo).
 * Most web audio is mono or stereo, so 2 is sufficient; the pool grows
 * lazily when audio with more channels arrives.
 */
function defaultPoolSize(): number {
  return 2;
}

/**
 * The audio worker `workerIndex` gets of a clip: worker 0 every channel (the
 * mono mix reads them all; its channel 0 stays at index 0), worker k ≥ 1
 * channel k alone, at index 0. Worker k computes nothing else, so a copy of
 * the other channels would be memory it never reads (#925). An empty list
 * (audio registered earlier, sent by reference) stays empty.
 */
function channelsForWorker(channelDataArrays: Float32Array[], workerIndex: number): Float32Array[] {
  if (workerIndex === 0 || channelDataArrays.length === 0) return channelDataArrays;
  return [channelDataArrays[workerIndex]];
}

/**
 * The audio sent with a one-channel compute-fft to worker `channelIndex`:
 * that channel alone, at index 0, since the request computes nothing else
 * (worker 0 included). An empty list (audio registered earlier) stays empty.
 */
function payloadForChannel(
  channelDataArrays: Float32Array[],
  channelIndex: number
): Float32Array[] {
  return channelDataArrays.length === 0 ? [] : [channelDataArrays[channelIndex]];
}

/**
 * Growth cap — beyond any real device's channel count. Channel indices past
 * the cap (only reachable via malformed canvas IDs) fail loudly rather than
 * silently rendering another channel's data.
 */
const MAX_POOL_CHANNELS = 32;

export function createReportingWorkerPool(
  createWorker: () => Worker,
  poolSize = defaultPoolSize()
): ReportingWorkerApi {
  if (poolSize > MAX_POOL_CHANNELS) {
    console.warn(
      '[dawcore-spectrogram] workerPoolSize ' +
        poolSize +
        ' exceeds the channel cap (' +
        MAX_POOL_CHANNELS +
        ') — clamping; channels beyond the cap are not servable'
    );
    poolSize = MAX_POOL_CHANNELS;
  }

  const workers: ReportingWorkerApi[] = [];
  // Tracks which clipIds have been synced to each worker so workers k ≥ 1 only
  // receive channel k on demand (first non-mono computeFFT) and still get
  // updates/removals if that clip is later re-registered or unregistered.
  const syncedClips: Set<string>[] = [];
  let terminated = false;
  // Registered clip audio, retained for lazy replay into workers k ≥ 1 and
  // lazily-created workers. Holds references only — the underlying buffers
  // are owned by the caller and copied per-transfer by the worker client.
  const registeredAudio = new Map<
    string,
    { channelDataArrays: Float32Array[]; sampleRate: number }
  >();

  let failedAt = -1;
  try {
    for (let i = 0; i < poolSize; i++) {
      failedAt = i;
      workers.push(createReportingWorker(createWorker()));
      syncedClips.push(new Set());
    }
    failedAt = -1;
  } catch (err) {
    for (const w of workers) {
      try {
        w.terminate();
      } catch (terminateErr) {
        console.warn(
          '[dawcore-spectrogram] pool constructor cleanup: terminate failed for worker — ' +
            String(terminateErr)
        );
      }
    }
    throw new Error(
      'Failed to create spectrogram worker pool (size=' +
        poolSize +
        ') at worker ' +
        failedAt +
        ': ' +
        (err instanceof Error ? err.message : String(err))
    );
  }

  /** Single source of the channel-index policy — every path throws the same way. */
  function assertValidChannelIndex(channelIndex: number): void {
    if (!Number.isInteger(channelIndex) || channelIndex < 0 || channelIndex >= MAX_POOL_CHANNELS) {
      throw new Error(
        '[dawcore-spectrogram] invalid channel index ' +
          shownValue(channelIndex) +
          ' (expected an integer in 0..' +
          (MAX_POOL_CHANNELS - 1) +
          ')'
      );
    }
  }

  /**
   * Return the worker owning `channelIndex`, growing the pool if needed.
   * Registered clips are not eagerly replayed on growth; each worker k ≥ 1
   * receives channel k lazily via `syncRegisteredAudio` on the first non-mono
   * `computeFFT` for a clip, so mono-only clips never occupy memory on worker k.
   */
  function ensureWorkerForChannel(channelIndex: number): ReportingWorkerApi {
    assertValidChannelIndex(channelIndex);
    if (terminated) {
      throw new Error('[dawcore-spectrogram] worker pool is terminated');
    }
    while (workers.length <= channelIndex) {
      workers.push(createReportingWorker(createWorker()));
      syncedClips.push(new Set());
    }
    return workers[channelIndex];
  }

  /**
   * Sync a registered clip's channel data to `workers[workerIndex]` on demand
   * before computing it. Worker 0 is synced eagerly in `registerAudioData`,
   * and here when it was created after that (a pool started with no worker);
   * workers k ≥ 1 are synced here on the first non-mono `computeFFT` (#1031).
   */
  function syncRegisteredAudio(workerIndex: number, clipId: string): void {
    const entry = registeredAudio.get(clipId);
    if (!entry || entry.channelDataArrays.length <= workerIndex) return;
    if (syncedClips[workerIndex].has(clipId)) return;
    workers[workerIndex].registerAudioData(
      clipId,
      channelsForWorker(entry.channelDataArrays, workerIndex),
      entry.sampleRate
    );
    syncedClips[workerIndex].add(clipId);
  }

  return {
    async computeFFT(
      params: SpectrogramWorkerFFTParams,
      generation = 0
    ): Promise<{ cacheKey: string }> {
      if (terminated) {
        throw new Error('[dawcore-spectrogram] worker pool is terminated');
      }
      // Channel count from the payload, falling back to pre-registered audio
      // (the client sends empty arrays for registered clips as an optimization).
      const channelCount =
        params.channelDataArrays.length ||
        registeredAudio.get(params.clipId)?.channelDataArrays.length ||
        0;
      if (channelCount === 0) {
        throw new Error(
          '[dawcore-spectrogram] computeFFT called with no channel data — ' +
            'pass channelDataArrays or registerAudioData the clip first'
        );
      }

      // Mono: single worker computes the mono mix (needs all channel data)
      if (params.mono) {
        const worker = ensureWorkerForChannel(0);
        syncRegisteredAudio(0, params.clipId);
        return worker.computeFFT(params, generation);
      }

      if (channelCount > MAX_POOL_CHANNELS) {
        throw new Error(
          '[dawcore-spectrogram] computeFFT: ' +
            channelCount +
            ' channels exceeds the pool channel cap (' +
            MAX_POOL_CHANNELS +
            ')'
        );
      }

      // Multi-channel: fan out one channel per worker, growing the pool when
      // audio has more channels than workers. Each worker finds its channel at
      // index 0 (registered: channelsForWorker; sent: payloadForChannel), so
      // each is asked for channelFilter 0. async: a channel that cannot be sent
      // rejects its own promise, and the ones under way are still waited for.
      const promises = Array.from({ length: channelCount }, async (_, i) => {
        const worker = ensureWorkerForChannel(i);
        syncRegisteredAudio(i, params.clipId);
        return worker.computeFFT(
          {
            ...params,
            channelDataArrays: payloadForChannel(params.channelDataArrays, i),
            channelFilter: 0,
          },
          generation
        );
      });
      // Use allSettled so one channel's failure doesn't drop surviving channel results.
      const settled = await Promise.allSettled(promises);
      const failures = settled.filter((s): s is PromiseRejectedResult => s.status === 'rejected');
      if (failures.length > 0) {
        // Aborts are normal control flow (generation superseded, or the clip's
        // audio replaced or removed mid-computation, #928) — never
        // warned, and never allowed to mask a real error when mixed (#562).
        const realErrors = failures.filter((f) => !(f.reason instanceof SpectrogramAbortError));
        for (let i = 1; i < realErrors.length; i++) {
          console.warn(
            '[dawcore-spectrogram] additional channel FFT failure (' +
              i +
              '): ' +
              (realErrors[i].reason instanceof Error
                ? realErrors[i].reason.message
                : String(realErrors[i].reason))
          );
        }
        throw (realErrors[0] ?? failures[0]).reason;
      }
      return (settled[0] as PromiseFulfilledResult<{ cacheKey: string }>).value;
    },

    // async so ensureWorkerForChannel's policy throws surface as rejections,
    // matching computeFFT, instead of escaping synchronously.
    async renderChunks(
      params: SpectrogramWorkerRenderChunksParams,
      generation = 0,
      onShown?: () => void
    ): Promise<void> {
      const worker = ensureWorkerForChannel(params.channelIndex);
      // Remap channelIndex to 0 — each worker stores its channel at index 0
      return worker.renderChunks({ ...params, channelIndex: 0 }, generation, onShown);
    },

    abortGeneration(generation: number): void {
      if (terminated) return;
      for (const w of workers) {
        w.abortGeneration(generation);
      }
    },

    registerCanvas(canvasId: string, canvas: OffscreenCanvas): void {
      // Validate BEFORE handing the OffscreenCanvas to any worker — a
      // rejected registration must not transfer (and strand) the canvas.
      try {
        ensureWorkerForChannel(parseChannelFromCanvasId(canvasId)).registerCanvas(canvasId, canvas);
      } catch (err) {
        console.warn(
          '[dawcore-spectrogram] registerCanvas("' +
            canvasId +
            '") rejected — canvas not registered: ' +
            (err instanceof Error ? err.message : String(err))
        );
      }
    },

    unregisterCanvas(canvasId: string): void {
      if (terminated) return;
      // Non-growing lookup: a canvas whose channel worker was never created
      // cannot be registered anywhere — spawning workers to deliver a no-op
      // unregister would be pure waste.
      const worker = workers[parseChannelFromCanvasId(canvasId)];
      if (!worker) return;
      worker.unregisterCanvas(canvasId);
    },

    registerAudioData(clipId: string, channelDataArrays: Float32Array[], sampleRate: number): void {
      if (terminated) return;
      // Retained for lazy replay into workers k ≥ 1 on first non-mono computeFFT.
      registeredAudio.set(clipId, { channelDataArrays, sampleRate });
      // Worker 0 serves both mono mixes and channel 0, so keep it synced eagerly.
      if (workers.length > 0) {
        if (channelDataArrays.length > 0) {
          workers[0].registerAudioData(clipId, channelsForWorker(channelDataArrays, 0), sampleRate);
          syncedClips[0].add(clipId);
        } else if (syncedClips[0].delete(clipId)) {
          workers[0].unregisterAudioData(clipId);
        }
      }
      // Workers k ≥ 1 receive channel k lazily on the first non-mono computeFFT
      // so mono-only workloads do not hold channel k (#1031). If worker i
      // already holds this clip, replace its audio (or drop it when re-registered
      // with fewer channels).
      for (let i = 1; i < workers.length; i++) {
        if (!syncedClips[i].has(clipId)) continue;
        if (i < channelDataArrays.length) {
          workers[i].registerAudioData(clipId, channelsForWorker(channelDataArrays, i), sampleRate);
        } else {
          syncedClips[i].delete(clipId);
          workers[i].unregisterAudioData(clipId);
        }
      }
    },

    unregisterAudioData(clipId: string): void {
      if (terminated) return;
      registeredAudio.delete(clipId);
      for (let i = 0; i < workers.length; i++) {
        syncedClips[i].delete(clipId);
        workers[i].unregisterAudioData(clipId);
      }
    },

    registeredAudioClipIds(): string[] {
      return [...registeredAudio.keys()];
    },

    terminate(): void {
      terminated = true;
      registeredAudio.clear();
      for (const clips of syncedClips) {
        clips.clear();
      }
      for (const w of workers) {
        w.terminate();
      }
    },
  };
}

export const createSpectrogramWorkerPool: (
  createWorker: () => Worker,
  poolSize?: number
) => SpectrogramWorkerApi = createReportingWorkerPool;
