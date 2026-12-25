/**
 * Peak generation pipeline: AudioBuffer → web worker → WaveformData → PeakData,
 * and given peaks (a clip's own `waveformData`, or its peaks file) → PeakData,
 * with no worker (#1262). Every call takes a clip's `PeaksSource`. Which of the
 * two is drawn, and whether the worker is asked, is core's `peaksToDraw` and
 * `wantsGeneratedPeaks`, the React editor's rule too.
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
import {
  clipSourceSamples,
  drawnChannelCount,
  finestZoomOfPeaks,
  peaksReachZoom,
  peaksToDraw,
  wantsGeneratedPeaks,
} from '@waveform-playlist/core';
import type { AudioClip, PeakData, PeaksView } from '@waveform-playlist/core';
import { createPeaksWorker, type PeaksWorkerApi } from './peaksWorker';
import { audioOf, ownPeaksOf, type PeaksSource } from './peaksSource';
import { BLANK_PEAKS } from './coarsePeaks';
import { cutPeaks, extractPeaks } from './waveformDataUtils';

/**
 * A slice in the source (`sourceRateOf`), with the clip's times when drawn on a
 * timeline: the position of its box, and the slice at the rate of other data.
 */
export interface PeakSlice {
  offsetSamples: number;
  durationSamples: number;
  timeline?: Pick<AudioClip, 'start' | 'offset' | 'duration' | 'startTick'>;
}

/** The slice in the data's own samples, which own peaks can count at another rate than the audio. */
function sliceIn(data: WaveformData, slice: Partial<PeakSlice> | undefined): Partial<PeakSlice> {
  return slice?.timeline ? clipSourceSamples(slice.timeline, data.sample_rate) : (slice ?? {});
}

export class PeakPipeline {
  private _worker: PeaksWorkerApi | null = null;
  /** The peaks the worker generated. */
  private _cache = new WeakMap<AudioBuffer, WaveformData>();
  /** The peaks file of a buffer's clips, at any rate. */
  private _files = new WeakMap<AudioBuffer, WaveformData>();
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
   *
   * `regeneratePeaks` is the editor's option of that name, read at each call.
   *
   * `_clipWidth` gives the exact box the editor draws in time or beats mode.
   *
   * `_warnCoarse` is told of a clip that is blank because its given peaks end
   * before the zoom, and has no generated ones to wait for.
   */
  constructor(
    baseScale = 128,
    bits: 8 | 16 = 16,
    viewRate: () => number | undefined = () => undefined,
    private readonly _regeneratePeaks: () => boolean = () => false,
    private readonly _clipWidth?: (clip: NonNullable<PeakSlice['timeline']>, spp: number) => number,
    private readonly _warnCoarse?: (given: WaveformData, clipId: string) => void
  ) {
    this._baseScale = baseScale;
    this._bits = bits;
    this._viewRate = viewRate;
  }

  /** The finest zoom of the view this data can be drawn at. */
  private _finestZoom(waveformData: WaveformData): number {
    return finestZoomOfPeaks(
      waveformData.scale,
      this._viewRate() ?? waveformData.sample_rate,
      waveformData.sample_rate
    );
  }

  /** The peaks file of a buffer's clips: the given peaks of each that has none of its own. */
  cacheWaveformData(audioBuffer: AudioBuffer, waveformData: WaveformData): void {
    this._files.set(audioBuffer, waveformData);
  }

  /** The peaks the app gave for this source: the clip's own, else its file's. */
  private _given(source: PeaksSource): WaveformData | undefined {
    const audio = audioOf(source);
    return ownPeaksOf(source) ?? (audio && this._files.get(audio));
  }

  /** The peaks the worker generated for this source. */
  private _generated(source: PeaksSource): WaveformData | undefined {
    const audio = audioOf(source);
    return audio && this._cache.get(audio);
  }

  /** The view as core's rule takes it. Without a view rate the data's own counts. */
  private _viewOf(data: WaveformData | undefined, samplesPerPixel: number): PeaksView {
    return {
      samplesPerPixel,
      viewRate: this._viewRate() ?? data?.sample_rate ?? 0,
      regeneratePeaks: this._regeneratePeaks(),
    };
  }

  /** Whether this data is fine enough for a zoom of the view. */
  private _reaches(data: WaveformData, samplesPerPixel: number): boolean {
    return peaksReachZoom(data, samplesPerPixel, this._viewOf(data, samplesPerPixel).viewRate);
  }

  /**
   * Whether this source's peaks come from the worker at a zoom: it has audio, and
   * its given peaks do not do there (core's `wantsGeneratedPeaks`).
   */
  needsWorker(source: PeaksSource, samplesPerPixel: number): boolean {
    if (!audioOf(source)) return false;
    const given = this._given(source);
    return wantsGeneratedPeaks(given, this._viewOf(given, samplesPerPixel));
  }

  /** Whether the source has given peaks to draw and no generated ones (yet). */
  hasOnlyGivenPeaks(source: PeaksSource): boolean {
    return this._given(source) !== undefined && this._generated(source) === undefined;
  }

  /** The data to cut for a zoom (core's `peaksToDraw`). */
  private _cached(source: PeaksSource, samplesPerPixel: number): WaveformData | undefined {
    const given = this._given(source);
    return peaksToDraw(given, this._generated(source), this._viewOf(given, samplesPerPixel));
  }

  /**
   * The peaks of a source with no data to cut at this zoom: blank when its given
   * ones do not reach it, with a warning unless the worker's are to come;
   * undefined when it was given none.
   */
  private _blank(source: PeaksSource, clipId: string): PeakData | undefined {
    const given = this._given(source);
    if (!given) return undefined;
    if (!(this._regeneratePeaks() && audioOf(source))) this._warnCoarse?.(given, clipId);
    return BLANK_PEAKS;
  }

  /**
   * How many channels a clip of this source is drawn with (core's
   * `drawnChannelCount`, the React editor's rule): one when the view is mono,
   * or when the audio or its given peaks (its own, or its file's) have one;
   * else the audio's, or without audio the peaks'. Known before any are
   * generated, and the same after: generated peaks that replace given ones add or
   * remove no row. The peaks below are cut with that many channels: the mono mix
   * when it is one.
   */
  drawnChannels(source: PeaksSource, viewMono: boolean): number {
    return drawnChannelCount({
      mono: viewMono,
      audioChannels: audioOf(source)?.numberOfChannels,
      peaksChannels: this._given(source)?.channels,
    });
  }

  /** Whether the peaks of this source are cut as the mono mix. */
  private _cutsMono(source: PeaksSource, viewMono: boolean): boolean {
    return this.drawnChannels(source, viewMono) === 1;
  }

  /** Cut for the current view (`cutPeaks`), also after a zoom or a trim. */
  private _extract(
    source: PeaksSource,
    data: WaveformData,
    samplesPerPixel: number,
    viewMono: boolean,
    slice?: Partial<PeakSlice>
  ): PeakData {
    const { offsetSamples, durationSamples } = sliceIn(data, slice);
    const viewRate = this._viewRate() ?? data.sample_rate;
    return cutPeaks(
      data,
      {
        samplesPerPixel,
        viewRate,
        mono: this._cutsMono(source, viewMono),
        width: () => {
          if (slice?.timeline && this._clipWidth) {
            return this._clipWidth(slice.timeline, samplesPerPixel);
          }
          // A slice without a position includes its last partial pixel.
          const samples = durationSamples ?? data.length * data.scale;
          return Math.ceil((samples * viewRate) / (data.sample_rate * samplesPerPixel));
        },
      },
      offsetSamples,
      durationSamples
    );
  }

  /**
   * Generate PeakData for a clip from its source.
   * Uses cached WaveformData when available; otherwise generates via worker.
   * Worker generates at baseScale (default 128); extractPeaks resamples to the requested zoom.
   * `viewMono` is the view's `mono`; the channels cut are `drawnChannels`'.
   */
  async generatePeaks(
    source: PeaksSource,
    samplesPerPixel: number,
    viewMono: boolean,
    offsetSamples?: number,
    durationSamples?: number,
    timeline?: PeakSlice['timeline']
  ): Promise<PeakData> {
    const audio = audioOf(source);
    const generated =
      audio && this.needsWorker(source, samplesPerPixel)
        ? await this._getWaveformData(audio)
        : undefined;
    const cached = this._cached(source, samplesPerPixel);
    if (!cached && this._given(source)) return BLANK_PEAKS;
    const waveformData = cached ?? generated;
    if (!waveformData) throw new Error('the source has no peaks and no audio');
    if (!this._reaches(waveformData, samplesPerPixel)) {
      console.warn(
        '[dawcore] Requested zoom ' +
          samplesPerPixel +
          ' spp is finer than the peaks generated from the audio (' +
          this._finestZoom(waveformData) +
          ' spp) — using available resolution'
      );
    }
    try {
      return this._extract(source, waveformData, samplesPerPixel, viewMono, {
        offsetSamples,
        durationSamples,
        timeline,
      });
    } catch (err) {
      console.warn('[dawcore] extractPeaks failed: ' + String(err));
      throw err;
    }
  }

  /**
   * Re-extract peaks for all clips at a new zoom level using cached WaveformData.
   * Returns a new Map of clipId → PeakData. Clips without cached data are skipped;
   * one whose given peaks do not reach the zoom is blank. When the requested scale
   * is finer than the generated data, peaks are clamped to its scale and a single
   * summary warning is logged.
   */
  reextractPeaks(
    clipSources: ReadonlyMap<string, PeaksSource>,
    samplesPerPixel: number,
    viewMono: boolean,
    clipOffsets?: ReadonlyMap<string, PeakSlice>
  ): Map<string, PeakData> {
    const result = new Map<string, PeakData>();
    let clampedCount = 0;
    let finestZoom = 0;
    for (const [clipId, source] of clipSources) {
      const cached = this._cached(source, samplesPerPixel);
      if (!cached) {
        const blank = this._blank(source, clipId);
        if (blank) result.set(clipId, blank);
      } else {
        if (!this._reaches(cached, samplesPerPixel)) {
          clampedCount++;
          finestZoom = Math.max(finestZoom, this._finestZoom(cached));
        }
        try {
          result.set(
            clipId,
            this._extract(source, cached, samplesPerPixel, viewMono, clipOffsets?.get(clipId))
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
          ' spp is finer than the peaks generated from the audio (' +
          finestZoom +
          ' spp) — ' +
          clampedCount +
          ' clip(s) using available resolution'
      );
    }
    return result;
  }

  /**
   * A clip's part of the data drawn at a zoom, at that data's own scale, with the
   * rate it counts samples at. Null when there is none to draw.
   * Used by variable-tempo segments which handle stretching themselves.
   */
  getBaseScalePeaks(
    source: PeaksSource,
    samplesPerPixel: number,
    viewMono: boolean,
    slice?: PeakSlice
  ): { peaks: PeakData; scale: number; rate: number } | null {
    const cached = this._cached(source, samplesPerPixel);
    if (!cached) return null;
    const { offsetSamples, durationSamples } = sliceIn(cached, slice);
    return {
      peaks: extractPeaks(
        cached,
        cached.scale,
        this._cutsMono(source, viewMono),
        offsetSamples,
        durationSamples
      ),
      scale: cached.scale,
      rate: cached.sample_rate,
    };
  }

  /**
   * The zoom limit of a source drawn from generated peaks, in samples at the
   * view's rate: the finest zoom these, or given ones beside them, can render at.
   * 0, no limit, without any: given peaks never limit the zoom (#1262).
   */
  getCachedScale(source: PeaksSource): number {
    const given = this._given(source);
    const generated = this._generated(source);
    if (!generated || (given && !this._regeneratePeaks())) return 0;
    const finest = this._finestZoom(generated);
    return given ? Math.min(finest, this._finestZoom(given)) : finest;
  }

  /**
   * Return the coarsest (largest) `getCachedScale` of the given clip sources.
   * Returns 0 if none limits the zoom.
   */
  getMaxCachedScale(clipSources: ReadonlyMap<string, PeaksSource>): number {
    let max = 0;
    for (const source of clipSources.values()) {
      max = Math.max(max, this.getCachedScale(source));
    }
    return max;
  }

  /** Failed worker requests for this source's audio so far (worklets'
   *  `MAX_PEAK_GENERATION_ATTEMPTS` says when to stop asking). */
  failedAttempts(source: PeaksSource): number {
    const audio = audioOf(source);
    return (audio && this._failures.get(audio)) ?? 0;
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
