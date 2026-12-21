/**
 * Peak generation pipeline: AudioBuffer → web worker → WaveformData → PeakData.
 *
 * Manages worker lifecycle, WaveformData caching per AudioBuffer (WeakMap),
 * inflight dedup, and peak extraction via resample() for any zoom level
 * coarser than the base scale.
 *
 * The base scale determines the finest zoom level that can be rendered without
 * regenerating. Resampling only works to coarser (larger) scales. Set baseScale
 * to the finest zoom level the user might need.
 */

import type WaveformData from 'waveform-data';
import { drawnChannelCount, finestZoomOfPeaks, peaksScaleAtZoom } from '@waveform-playlist/core';
import type { PeakData } from '@waveform-playlist/core';
import { createPeaksWorker, type PeaksWorkerApi } from './peaksWorker';
import { extractPeaks } from './waveformDataUtils';

export class PeakPipeline {
  private _worker: PeaksWorkerApi | null = null;
  private _cache = new WeakMap<AudioBuffer, WaveformData>();
  /** The channels of a buffer's peaks file (`cacheWaveformData`, `notePeaksFile`). */
  private _peaksFileChannels = new WeakMap<AudioBuffer, number>();
  private _inflight = new WeakMap<AudioBuffer, Promise<WaveformData>>();
  private _failures = new WeakMap<AudioBuffer, number>();
  /** Workers this pipeline ended: what they were doing was cancelled, not failed. */
  private _ended = new WeakSet<PeaksWorkerApi>();
  private _baseScale: number;
  private _bits: 8 | 16;
  private _viewRate: () => number | undefined;

  /**
   * `viewRate` gives the rate the `samplesPerPixel` of the calls below counts
   * samples at (the editor's), read at each call. Peaks of a buffer at another
   * rate are cut at the scale that fills the clip's box (core's
   * `peaksScaleAtZoom`, the React editor's rule too). Without it, the zoom is
   * taken to be in the buffer's own samples.
   */
  constructor(
    baseScale = 128,
    bits: 8 | 16 = 16,
    viewRate: () => number | undefined = () => undefined
  ) {
    this._baseScale = baseScale;
    this._bits = bits;
    this._viewRate = viewRate;
  }

  /** The scale to cut this data at for a zoom of the view. */
  private _scaleAtZoom(waveformData: WaveformData, samplesPerPixel: number): number {
    return peaksScaleAtZoom(
      samplesPerPixel,
      this._viewRate() ?? waveformData.sample_rate,
      waveformData.sample_rate
    );
  }

  /** The finest zoom of the view this data can be drawn at. */
  private _finestZoom(waveformData: WaveformData): number {
    return finestZoomOfPeaks(
      waveformData.scale,
      this._viewRate() ?? waveformData.sample_rate,
      waveformData.sample_rate
    );
  }

  /**
   * Inject externally-loaded WaveformData (e.g., from a .dat file) into the cache.
   * Prevents worker generation for this AudioBuffer on all subsequent calls.
   */
  cacheWaveformData(audioBuffer: AudioBuffer, waveformData: WaveformData): void {
    this._cache.set(audioBuffer, waveformData);
    this.notePeaksFile(audioBuffer, waveformData.channels);
  }

  /**
   * The channels of the buffer's peaks file, also one that is not drawn from
   * (at another rate than the buffer): they count in `drawnChannels`, as in
   * the React editor, which counts a file at any rate.
   */
  notePeaksFile(audioBuffer: AudioBuffer, channels: number): void {
    this._peaksFileChannels.set(audioBuffer, channels);
  }

  /**
   * How many channels a clip of this buffer is drawn with (core's
   * `drawnChannelCount`, the React editor's rule): one when the view is mono,
   * or when the audio or its peaks file (at any rate) has one; else the
   * audio's. Known from the buffer alone, before its peaks are made. The
   * peaks below are cut with that many channels: the mono mix when it is one.
   */
  drawnChannels(audioBuffer: AudioBuffer, viewMono: boolean): number {
    return drawnChannelCount({
      mono: viewMono,
      audioChannels: audioBuffer.numberOfChannels,
      peaksChannels: this._peaksFileChannels.get(audioBuffer),
    });
  }

  /** Whether the peaks of this buffer are cut as the mono mix. */
  private _cutsMono(audioBuffer: AudioBuffer, viewMono: boolean): boolean {
    return this.drawnChannels(audioBuffer, viewMono) === 1;
  }

  /**
   * Generate PeakData for a clip from its AudioBuffer.
   * Uses cached WaveformData when available; otherwise generates via worker.
   * Worker generates at baseScale (default 128); extractPeaks resamples to the requested zoom.
   * `viewMono` is the view's `mono`; the channels cut are `drawnChannels`'.
   */
  async generatePeaks(
    audioBuffer: AudioBuffer,
    samplesPerPixel: number,
    viewMono: boolean,
    offsetSamples?: number,
    durationSamples?: number
  ): Promise<PeakData> {
    const waveformData = await this._getWaveformData(audioBuffer);
    const effectiveScale = this._clampScale(waveformData, samplesPerPixel);
    try {
      return extractPeaks(
        waveformData,
        effectiveScale,
        this._cutsMono(audioBuffer, viewMono),
        offsetSamples,
        durationSamples
      );
    } catch (err) {
      console.warn('[dawcore] extractPeaks failed: ' + String(err));
      throw err;
    }
  }

  /**
   * Re-extract peaks for all clips at a new zoom level using cached WaveformData.
   * Returns a new Map of clipId → PeakData. Clips without cached data are skipped.
   * When the requested scale is finer than cached data, peaks are clamped to the
   * cached scale and a single summary warning is logged.
   */
  reextractPeaks(
    clipBuffers: ReadonlyMap<string, AudioBuffer>,
    samplesPerPixel: number,
    viewMono: boolean,
    clipOffsets?: ReadonlyMap<string, { offsetSamples: number; durationSamples: number }>
  ): Map<string, PeakData> {
    const result = new Map<string, PeakData>();
    let clampedCount = 0;
    let finestZoom = 0;
    for (const [clipId, audioBuffer] of clipBuffers) {
      const cached = this._cache.get(audioBuffer);
      if (cached) {
        const effectiveScale = this._clampScale(cached, samplesPerPixel, false);
        if (effectiveScale !== this._scaleAtZoom(cached, samplesPerPixel)) {
          clampedCount++;
          finestZoom = Math.max(finestZoom, this._finestZoom(cached));
        }
        try {
          const offsets = clipOffsets?.get(clipId);
          result.set(
            clipId,
            extractPeaks(
              cached,
              effectiveScale,
              this._cutsMono(audioBuffer, viewMono),
              offsets?.offsetSamples,
              offsets?.durationSamples
            )
          );
        } catch (err) {
          console.warn('[dawcore] reextractPeaks failed for clip ' + clipId + ': ' + String(err));
        }
      }
    }
    if (clampedCount > 0) {
      console.warn(
        '[dawcore] Requested zoom ' +
          samplesPerPixel +
          ' spp is finer than pre-computed peaks (' +
          finestZoom +
          ' spp) — ' +
          clampedCount +
          ' clip(s) using available resolution'
      );
    }
    return result;
  }

  /**
   * Clamp requested scale to cached WaveformData scale.
   * WaveformData.resample() can only go coarser — if the requested zoom is
   * finer than the cached data, use the cached scale. Set warn=true to log
   * (default); reextractPeaks passes false and logs a single summary instead.
   */
  private _clampScale(waveformData: WaveformData, samplesPerPixel: number, warn = true): number {
    const requestedScale = this._scaleAtZoom(waveformData, samplesPerPixel);
    if (requestedScale < waveformData.scale) {
      if (warn) {
        console.warn(
          '[dawcore] Requested zoom ' +
            samplesPerPixel +
            ' spp is finer than pre-computed peaks (' +
            this._finestZoom(waveformData) +
            ' spp) — using available resolution'
        );
      }
      return waveformData.scale;
    }
    return requestedScale;
  }

  /**
   * Extract peaks at the base scale from cached WaveformData.
   * Returns null if no cached data exists for this buffer.
   * Used by variable-tempo segments which handle stretching themselves.
   */
  getBaseScalePeaks(
    audioBuffer: AudioBuffer,
    viewMono: boolean,
    offsetSamples?: number,
    durationSamples?: number
  ): { peaks: PeakData; scale: number } | null {
    const cached = this._cache.get(audioBuffer);
    if (!cached) return null;
    return {
      peaks: extractPeaks(
        cached,
        cached.scale,
        this._cutsMono(audioBuffer, viewMono),
        offsetSamples,
        durationSamples
      ),
      scale: cached.scale,
    };
  }

  /** The finest zoom of the view the buffer's peaks can render at — 0 when not
   *  cached: the scale of its cached WaveformData (baseScale for worker
   *  generation, its own for injected .dat data), in samples at the view's rate. */
  getCachedScale(audioBuffer: AudioBuffer): number {
    const cached = this._cache.get(audioBuffer);
    return cached ? this._finestZoom(cached) : 0;
  }

  /**
   * Return the coarsest (largest) `getCachedScale` of the given clip buffers.
   * Returns 0 if none are cached.
   */
  getMaxCachedScale(clipBuffers: ReadonlyMap<string, AudioBuffer>): number {
    let max = 0;
    for (const audioBuffer of clipBuffers.values()) {
      max = Math.max(max, this.getCachedScale(audioBuffer));
    }
    return max;
  }

  /** Failed worker requests for this buffer so far (worklets'
   *  `MAX_PEAK_GENERATION_ATTEMPTS` says when to stop asking). */
  failedAttempts(audioBuffer: AudioBuffer): number {
    return this._failures.get(audioBuffer) ?? 0;
  }

  /** Ends the worker. What it was making rejects with an `AbortError`, and a
   *  later request for the same buffer goes to a new worker. */
  terminate() {
    if (this._worker) {
      this._ended.add(this._worker);
      this._worker.terminate();
    }
    this._worker = null;
    this._inflight = new WeakMap();
  }

  private async _getWaveformData(audioBuffer: AudioBuffer): Promise<WaveformData> {
    const cached = this._cache.get(audioBuffer);
    if (cached) return cached;

    const inflight = this._inflight.get(audioBuffer);
    if (inflight) return inflight;

    // Also replace a crashed worker (onerror marks it terminated) — reusing
    // it would reject every later generatePeaks for the editor's lifetime.
    if (!this._worker || this._worker.isTerminated()) {
      this._worker = createPeaksWorker();
    }

    // Generate at baseScale — the finest zoom we can resample from
    // .slice() channel buffers to avoid detaching the original AudioBuffer views
    const channels: ArrayBuffer[] = [];
    for (let c = 0; c < audioBuffer.numberOfChannels; c++) {
      channels.push(audioBuffer.getChannelData(c).slice().buffer as ArrayBuffer);
    }

    const worker = this._worker;
    // The map of this request: terminate() replaces it, and a late answer of
    // an ended worker must not drop a request made since.
    const inflightMap = this._inflight;
    const promise = worker
      .generate({
        channels,
        length: audioBuffer.length,
        sampleRate: audioBuffer.sampleRate,
        scale: this._baseScale,
        bits: this._bits,
        splitChannels: true,
      })
      .then((waveformData) => {
        this._cache.set(audioBuffer, waveformData);
        inflightMap.delete(audioBuffer);
        return waveformData;
      })
      .catch((err) => {
        // Not warned here: the caller warns once.
        inflightMap.delete(audioBuffer);
        if (this._ended.has(worker)) {
          // terminate() (the editor left the page) is not a failure of the
          // buffer, as React does not count its unmount's terminate.
          throw new DOMException(
            'Peak generation cancelled: the peaks worker was ended',
            'AbortError'
          );
        }
        this._failures.set(audioBuffer, this.failedAttempts(audioBuffer) + 1);
        throw err;
      });

    inflightMap.set(audioBuffer, promise);
    return promise;
  }
}
