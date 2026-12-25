/**
 * Peak generation pipeline: AudioBuffer → web worker → WaveformData → PeakData,
 * and given peaks (a clip's own `waveformData`, or its peaks file) → PeakData,
 * with no worker (#1262). Every call takes a clip's `PeaksSource`. Which of the
 * two is drawn, and whether the worker is asked, is core's `peaksToDraw` and
 * `wantsGeneratedPeaks`, the React editor's rule too.
 *
 * Manages worker lifecycle, WaveformData caching per AudioBuffer (core's `GeneratedPeaks`,
 * the React editor's too),
 * inflight dedup, and peak extraction via resample().
 *
 * Resampling only goes to coarser (larger) scales. The worker generates at the
 * base scale, and at a zoom finer than that again, at the base scale halved as
 * often as the zoom needs (`_scaleFor`), to a peak for each sample where the
 * waveform is a line through them: no zoom is out of reach, and a zoom in
 * by small steps asks for one job per halving (#1262). `releaseFinePeaks` frees
 * what only a finer zoom needed.
 */

import type WaveformData from 'waveform-data';
import {
  GeneratedPeaks,
  clipSourceSamples,
  drawnChannelCount,
  peaksReachZoom,
  peaksToDraw,
  wantsGeneratedPeaks,
} from '@waveform-playlist/core';
import type { AudioClip, PeakData, PeaksView } from '@waveform-playlist/core';
import { createPeaksWorker, type PeaksWorkerApi } from './peaksWorker';
import { audioOf, ownPeaksOf, type PeaksSource } from './peaksSource';
import { BLANK_PEAKS } from './coarsePeaks';
import { cutPeaks, exactZoomView, extractPeaks, withNext } from './waveformDataUtils';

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
  private _cache: GeneratedPeaks<WaveformData>;
  /** The peaks file of a buffer's clips, at any rate. */
  private _files = new WeakMap<AudioBuffer, WaveformData>();
  private _inflight = new WeakMap<AudioBuffer, Promise<WaveformData>>();
  private _failures = new WeakMap<AudioBuffer, number>();
  /** Workers this pipeline ended: what they were doing was cancelled, not failed. */
  private _ended = new WeakSet<PeaksWorkerApi>();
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
   *
   * `_exactZoom` gives the zoom on the page before it was rounded up to whole
   * samples (beats mode): the one the peaks are made fine enough for, and drawn at.
   */
  constructor(
    baseScale = 128,
    bits: 8 | 16 = 16,
    viewRate: () => number | undefined = () => undefined,
    private readonly _regeneratePeaks: () => boolean = () => false,
    private readonly _clipWidth?: (clip: NonNullable<PeakSlice['timeline']>, spp: number) => number,
    private readonly _warnCoarse?: (given: WaveformData, clipId: string, hasAudio: boolean) => void,
    private readonly _exactZoom?: () => number
  ) {
    this._cache = new GeneratedPeaks(baseScale);
    this._bits = bits;
    this._viewRate = viewRate;
  }

  /** The zoom to cut for. The page can be at another by now than the one asked for. */
  private _zoomView(samplesPerPixel: number) {
    return exactZoomView(samplesPerPixel, this._exactZoom?.());
  }

  /** The scale to generate a buffer's peaks at for a zoom. */
  private _scaleFor(audio: AudioBuffer, samplesPerPixel: number): number {
    const viewRate = this._viewRate() ?? audio.sampleRate;
    const { exactSamplesPerPixel = samplesPerPixel } = this._zoomView(samplesPerPixel);
    return this._cache.scaleFor(exactSamplesPerPixel, viewRate, audio.sampleRate);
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

  /** The generated peaks to cut for a zoom, when there are any that fine. */
  private _generated(source: PeaksSource, samplesPerPixel: number): WaveformData | undefined {
    const audio = audioOf(source);
    return audio && this._cache.at(audio, this._scaleFor(audio, samplesPerPixel));
  }

  /** The view as core's rule takes it. Without a view rate the data's own counts. */
  private _viewOf(data: WaveformData | undefined, samplesPerPixel: number): PeaksView {
    return {
      samplesPerPixel,
      viewRate: this._viewRate() ?? data?.sample_rate ?? 0,
      regeneratePeaks: this._regeneratePeaks(),
    };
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

  /** Whether the worker still has peaks to generate for this source at a zoom:
   *  its own are wanted there, and there are none that fine. */
  needsGeneration(source: PeaksSource, samplesPerPixel: number): boolean {
    const audio = audioOf(source);
    if (!audio || !this.needsWorker(source, samplesPerPixel)) return false;
    return !this._cache.at(audio, this._scaleFor(audio, samplesPerPixel));
  }

  /**
   * Free the finer generated peaks that none of the sources needs at the zoom,
   * once the view has rested (core's `releaseFineAtRest`). Both are read then.
   * A later close zoom generates them again.
   */
  releaseFinePeaks(sources: () => Iterable<PeaksSource>, samplesPerPixel: () => number): void {
    this._cache.releaseFineAtRest(() => {
      const zoom = samplesPerPixel();
      const needed = new Set<AudioBuffer>();
      for (const source of sources()) {
        const audio = audioOf(source);
        if (!audio || !this.needsWorker(source, zoom)) continue;
        if (this._cache.isFine(this._scaleFor(audio, zoom))) needed.add(audio);
      }
      return needed;
    });
  }

  /** The same at once, when a wait is running: the editor leaves the page. */
  releaseFinePeaksNow(): void {
    this._cache.releaseFineNow();
  }

  /** Whether the source has given peaks, or generated ones of any scale. */
  hasPeaks(source: PeaksSource): boolean {
    const audio = audioOf(source);
    return this._given(source) !== undefined || (!!audio && this._cache.has(audio));
  }

  /** The data to cut for a zoom (core's `peaksToDraw`), when it reaches it. */
  private _cached(source: PeaksSource, samplesPerPixel: number): WaveformData | undefined {
    const given = this._given(source);
    const data = peaksToDraw(
      given,
      this._generated(source, samplesPerPixel),
      this._viewOf(given, samplesPerPixel)
    );
    const viewRate = this._viewRate() ?? data?.sample_rate ?? 0;
    return data && peaksReachZoom(data, samplesPerPixel, viewRate) ? data : undefined;
  }

  /**
   * The peaks of a source with no data to cut at this zoom: blank when those it
   * has do not reach it, with a warning for given ones unless the worker's are to
   * come; undefined when it has none.
   */
  private _blank(source: PeaksSource, clipId: string): PeakData | undefined {
    const given = this._given(source);
    if (!given) return this.hasPeaks(source) ? BLANK_PEAKS : undefined;
    const hasAudio = audioOf(source) !== undefined;
    if (!(this._regeneratePeaks() && hasAudio)) this._warnCoarse?.(given, clipId, hasAudio);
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
    const zoom = this._zoomView(samplesPerPixel);
    return cutPeaks(
      data,
      {
        ...zoom,
        viewRate,
        mono: this._cutsMono(source, viewMono),
        width: () => {
          if (slice?.timeline && this._clipWidth) {
            return this._clipWidth(slice.timeline, samplesPerPixel);
          }
          // A slice without a position includes its last partial pixel.
          const samples = durationSamples ?? data.length * data.scale;
          const { exactSamplesPerPixel: exact = samplesPerPixel } = zoom;
          return Math.ceil((samples * viewRate) / (data.sample_rate * exact));
        },
      },
      offsetSamples,
      durationSamples
    );
  }

  /**
   * Generate PeakData for a clip from its source.
   * Uses cached WaveformData when available; otherwise generates via worker.
   * The worker generates at `_scaleFor`; extractPeaks resamples to the requested zoom.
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
    if (audio && this.needsWorker(source, samplesPerPixel)) {
      await this._getWaveformData(audio, this._scaleFor(audio, samplesPerPixel));
    }
    const waveformData = this._cached(source, samplesPerPixel);
    if (!waveformData) {
      if (this.hasPeaks(source)) return BLANK_PEAKS;
      throw new Error('the source has no peaks and no audio');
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
   * one whose peaks do not reach the zoom is blank, for generated ones until the
   * worker's finer ones are there (as in the React editor).
   */
  reextractPeaks(
    clipSources: ReadonlyMap<string, PeaksSource>,
    samplesPerPixel: number,
    viewMono: boolean,
    clipOffsets?: ReadonlyMap<string, PeakSlice>
  ): Map<string, PeakData> {
    const result = new Map<string, PeakData>();
    for (const [clipId, source] of clipSources) {
      const cached = this._cached(source, samplesPerPixel);
      if (!cached) {
        const blank = this._blank(source, clipId);
        if (blank) result.set(clipId, blank);
      } else {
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
        cached.scale === 1 ? withNext(durationSamples) : durationSamples
      ),
      scale: cached.scale,
      rate: cached.sample_rate,
    };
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

  /**
   * The buffer's generated peaks: those at `scale` or finer when there are any,
   * else those of the job in progress, else of a new one. The job in progress
   * can be one for a coarser zoom. It is not followed by another here: this
   * zoom can be gone by then, and the editor asks again when it is not.
   */
  private async _getWaveformData(audioBuffer: AudioBuffer, scale: number): Promise<WaveformData> {
    const cached = this._cache.at(audioBuffer, scale);
    if (cached) return cached;

    const inflight = this._inflight.get(audioBuffer);
    if (inflight) return inflight;

    // Also replace a crashed worker (onerror marks it terminated) — reusing
    // it would reject every later generatePeaks for the editor's lifetime.
    if (!this._worker || this._worker.isTerminated()) {
      this._worker = createPeaksWorker();
    }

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
        scale,
        bits: this._bits,
        splitChannels: true,
      })
      .then((waveformData) => {
        this._cache.set(audioBuffer, waveformData, scale);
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
