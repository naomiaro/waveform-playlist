import { parseSpectrogramCanvasId, shownValue } from '@waveform-playlist/core';
import {
  createReportingWorker,
  type PoolWorkerApi,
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
 * Each worker holds only the audio it is asked to compute (#925, #1031): worker
 * 0 every channel of a registered clip (it computes channel 0 and the mono mix),
 * worker k ≥ 1 channel k alone, at index 0, from the clip's first request that is
 * not mono. That copy comes from worker 0, not from the arrays that were
 * registered: Firefox empties what `getChannelData()` gave once the buffer is
 * played. Canvases are routed to the worker for their channel. A multi-channel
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

/** The audio registered under an id. A new one each time the id is registered. */
interface RegisteredClip {
  readonly channelCount: number;
  /** The workers k ≥ 1 that have been given their channel, or are about to be. */
  readonly given: Map<number, Promise<void>>;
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

  const workers: PoolWorkerApi[] = [];
  let terminated = false;
  const registeredClips = new Map<string, RegisteredClip>();

  let failedAt = -1;
  try {
    for (let i = 0; i < poolSize; i++) {
      failedAt = i;
      workers.push(createReportingWorker(createWorker()));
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
   * A new worker is given a clip's audio when it is asked to compute it (`giveChannel`).
   */
  function ensureWorkerForChannel(channelIndex: number): PoolWorkerApi {
    assertValidChannelIndex(channelIndex);
    if (terminated) {
      throw new Error('[dawcore-spectrogram] worker pool is terminated');
    }
    while (workers.length <= channelIndex) {
      workers.push(createReportingWorker(createWorker()));
    }
    return workers[channelIndex];
  }

  /**
   * Settles once worker `channelIndex` has its channel of the clip: worker 0 has
   * every one, and the others get theirs from it the first time. Undefined when
   * there is nothing to wait for.
   */
  function giveChannel(channelIndex: number, clipId: string): Promise<void> | undefined {
    const clip = registeredClips.get(clipId);
    if (!clip || channelIndex === 0 || channelIndex >= clip.channelCount) return undefined;
    const underWay = clip.given.get(channelIndex);
    if (underWay) return underWay;
    const worker = ensureWorkerForChannel(channelIndex);
    const given = workers[0].readChannel(clipId, channelIndex).then((audio) => {
      // Replaced or removed while it was read: as a computation of the old audio ends (#928).
      if (registeredClips.get(clipId) !== clip) throw new SpectrogramAbortError();
      worker.giveChannel(clipId, audio);
    });
    clip.given.set(channelIndex, given);
    // The next request asks again.
    given.catch(() => clip.given.delete(channelIndex));
    return given;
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
        params.channelDataArrays.length || registeredClips.get(params.clipId)?.channelCount || 0;
      if (channelCount === 0) {
        throw new Error(
          '[dawcore-spectrogram] computeFFT called with no channel data — ' +
            'pass channelDataArrays or registerAudioData the clip first'
        );
      }

      // Mono: single worker computes the mono mix (needs all channel data)
      if (params.mono) {
        return ensureWorkerForChannel(0).computeFFT(params, generation);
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
      // index 0 (registered: giveChannel; sent: payloadForChannel), so each is
      // asked for channelFilter 0.
      const channels = Array.from({ length: channelCount }, (_, i) => i);
      // Asked of worker 0 before it starts to compute its own channel.
      const given = channels.map((i) => giveChannel(i, params.clipId));
      const clip = registeredClips.get(params.clipId);
      // async: a channel that fails rejects its own promise, and the others are waited for.
      const promises = channels.map(async (i) => {
        const worker = ensureWorkerForChannel(i);
        if (given[i]) {
          await given[i];
          // Also when it had its channel already: the wait still ends a microtask
          // later, and a change in between has told the worker to drop the clip.
          if (registeredClips.get(params.clipId) !== clip) throw new SpectrogramAbortError();
        }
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
      const channelCount = channelDataArrays.length;
      if (channelCount > 0) {
        ensureWorkerForChannel(0).registerAudioData(clipId, channelDataArrays, sampleRate);
      } else {
        workers[0]?.unregisterAudioData(clipId);
      }
      registeredClips.set(clipId, { channelCount, given: new Map() });
      // What the others hold or have computed under this id is from other audio.
      for (const w of workers.slice(1)) w.unregisterAudioData(clipId);
    },

    unregisterAudioData(clipId: string): void {
      if (terminated) return;
      registeredClips.delete(clipId);
      for (const w of workers) w.unregisterAudioData(clipId);
    },

    registeredAudioClipIds(): string[] {
      return [...registeredClips.keys()];
    },

    terminate(): void {
      terminated = true;
      registeredClips.clear();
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
