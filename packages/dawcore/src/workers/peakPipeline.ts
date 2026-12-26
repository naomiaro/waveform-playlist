/**
 * Peak generation pipeline: AudioBuffer → web worker → WaveformData → PeakData,
 * and given peaks (a clip's own `waveformData`, or its peaks file) → PeakData,
 * with no worker (#1262). Every call takes a clip's `PeaksSource`. Which of the
 * two is drawn, and whether the worker is asked, is core's `peaksToDraw` and
 * `wantsGeneratedPeaks`, the React editor's rule too.
 *
 * Manages worker lifecycle, WaveformData caching per AudioBuffer, inflight dedup,
 * and the cut. A buffer needs one job: core's `cutAudioPeaks` (the React editor's
 * too) gives the bars at every zoom from those peaks and the audio itself.
 */

import type WaveformData from 'waveform-data';
import {
  GENERATED_PEAKS_SCALE,
  audioBars,
  audioSamples,
  clipSourceSamples,
  cutAudioPeaks,
  drawnChannelCount,
  peaksReachZoom,
  peaksToDraw,
  sampleLineZoom,
  segmentPosition,
  wantsGeneratedPeaks,
} from '@waveform-playlist/core';
import type { AudioClip, ClipSegment, PeakData, PeaksView } from '@waveform-playlist/core';
import { createPeaksWorker, type PeaksWorkerApi } from './peaksWorker';
import { audioOf, ownPeaksOf, type PeaksSource } from './peaksSource';
import { BLANK_PEAKS } from './coarsePeaks';
import { KeptByClip } from './keptByClip';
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
  private _cache = new WeakMap<AudioBuffer, WaveformData>();
  /** The peaks file of a buffer's clips, at any rate. */
  private _files = new WeakMap<AudioBuffer, WaveformData>();
  /** The last cut of `segmentPeaks`, by clip. */
  private readonly _segmentCuts = new KeptByClip<{ peaks: PeakData; segments?: ClipSegment[] }>();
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
    private readonly _scale = GENERATED_PEAKS_SCALE,
    bits: 8 | 16 = 16,
    viewRate: () => number | undefined = () => undefined,
    private readonly _regeneratePeaks: () => boolean = () => false,
    private readonly _clipWidth?: (clip: NonNullable<PeakSlice['timeline']>, spp: number) => number,
    private readonly _warnCoarse?: (given: WaveformData, clipId: string, hasAudio: boolean) => void,
    private readonly _exactZoom?: () => number
  ) {
    this._bits = bits;
    this._viewRate = viewRate;
  }

  /** The zoom to cut for. The page can be at another by now than the one asked for. */
  private _zoomView(samplesPerPixel: number) {
    return exactZoomView(samplesPerPixel, this._exactZoom?.());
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

  /** The generated peaks of a source's audio, when they are there. */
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

  /**
   * Whether this source's peaks come from the worker at a zoom: it has audio, and
   * its given peaks do not do there (core's `wantsGeneratedPeaks`).
   */
  needsWorker(source: PeaksSource, samplesPerPixel: number): boolean {
    if (!audioOf(source)) return false;
    const given = this._given(source);
    return wantsGeneratedPeaks(given, this._viewOf(given, samplesPerPixel));
  }

  /** Whether the worker still has peaks to generate for this source at a zoom. */
  needsGeneration(source: PeaksSource, samplesPerPixel: number): boolean {
    return this.needsWorker(source, samplesPerPixel) && !this._generated(source);
  }

  /** Whether the source has given peaks, or generated ones. */
  hasPeaks(source: PeaksSource): boolean {
    return (this._given(source) ?? this._generated(source)) !== undefined;
  }

  /** The data to cut for a zoom (core's `peaksToDraw`), when it reaches it. */
  private _cached(source: PeaksSource, samplesPerPixel: number): WaveformData | undefined {
    const given = this._given(source);
    const generated = this._generated(source);
    const data = peaksToDraw(given, generated, this._viewOf(given, samplesPerPixel));
    if (!data || data === generated) return data;
    const viewRate = this._viewRate() ?? data.sample_rate;
    return peaksReachZoom(data, samplesPerPixel, viewRate) ? data : undefined;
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
    const mono = this._cutsMono(source, viewMono);
    const { exactSamplesPerPixel: exact = samplesPerPixel } = zoom;
    const audio = data === this._generated(source) ? audioOf(source) : undefined;
    const width = () => {
      if (slice?.timeline && this._clipWidth) {
        return this._clipWidth(slice.timeline, samplesPerPixel);
      }
      // A slice without a position includes its last partial pixel.
      const samples = durationSamples ?? audio?.length ?? data.length * data.scale;
      return Math.ceil((samples * viewRate) / (data.sample_rate * exact));
    };
    if (audio) {
      return cutAudioPeaks(audio, data, {
        samplesPerPixel: exact,
        viewRate,
        mono,
        offsetSamples,
        durationSamples,
        width: width(),
      });
    }
    return cutPeaks(data, { ...zoom, viewRate, mono, width }, offsetSamples, durationSamples);
  }

  /**
   * Generate PeakData for a clip from its source.
   * Uses cached WaveformData when available; otherwise generates via worker.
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
      await this._getWaveformData(audio);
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
   * one whose given peaks do not reach the zoom is blank until the worker's are
   * there (as in the React editor).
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
   * The unit of the segments a clip under a changing tempo is drawn in, for
   * `segmentPeaks`: samples per peak, and the rate they are counted at. One
   * sample where the source is drawn from its audio. Null when there is nothing
   * to draw.
   */
  segmentScale(
    source: PeaksSource,
    samplesPerPixel: number
  ): { scale: number; rate: number } | null {
    const cached = this._cached(source, samplesPerPixel);
    if (!cached) return null;
    const isGenerated = cached === this._generated(source);
    return { scale: isGenerated ? 1 : cached.scale, rate: cached.sample_rate };
  }

  /**
   * What to draw of a clip under a changing tempo, whose pixels are of different
   * lengths. From its audio: exact bars, one per pixel, so without
   * `segments`, and at the closest zooms its samples. From given
   * peaks: those, for the drawing to stretch over the segments. Kept until the
   * clip, the view or `tempo` (`TempoSteps.stamp`) is another one: the editor asks
   * at each render, and `segments` is only called for a new cut. Times without an
   * `id` (a drag's) are cut each time.
   */
  segmentPeaks(
    clip: Pick<AudioClip, 'start' | 'offset' | 'duration'> & Partial<Pick<AudioClip, 'id'>>,
    source: PeaksSource,
    view: { samplesPerPixel: number; mono: boolean; width: number },
    { tempo, segments: segmentsOf }: { tempo: object; segments: () => ClipSegment[] }
  ): { peaks: PeakData; segments?: ClipSegment[] } | null {
    const data = this._cached(source, view.samplesPerPixel);
    if (!data) return null;
    const { exactSamplesPerPixel: zoom = view.samplesPerPixel } = this._zoomView(
      view.samplesPerPixel
    );
    const viewRate = this._viewRate() ?? data.sample_rate;
    const mono = this._cutsMono(source, view.mono);
    const key = [data, zoom, viewRate, mono, view.width, tempo];
    return this._segmentCuts.get(clip, key, () =>
      this._cutSegments(
        clip,
        source,
        data,
        { zoom, viewRate, mono, width: view.width },
        segmentsOf()
      )
    );
  }

  /** Forgets the segments' cuts of the clips that are not in the editor. */
  keepOnly(clipIds: ReadonlySet<string>): void {
    this._segmentCuts.keepOnly(clipIds);
  }

  private _cutSegments(
    clip: Pick<AudioClip, 'start' | 'offset' | 'duration'>,
    source: PeaksSource,
    data: WaveformData,
    view: { zoom: number; viewRate: number; mono: boolean; width: number },
    segments: ClipSegment[]
  ): { peaks: PeakData; segments?: ClipSegment[] } {
    const { zoom, viewRate, mono, width } = view;
    const part = { ...clipSourceSamples(clip, data.sample_rate), mono };
    const audio = audioOf(source);
    const isAudio = audio !== undefined && data === this._generated(source);
    const isBars = isAudio && sampleLineZoom(1, zoom, viewRate, data.sample_rate) === undefined;
    const { offsetSamples, durationSamples } = part;
    let peaks: PeakData;
    if (isBars) {
      const inPart = segmentPosition(segments);
      const sampleAt = (x: number) => offsetSamples + inPart(x);
      peaks = audioBars(audio, data, { length: width, sampleAt, mono });
    } else if (isAudio) {
      peaks = audioSamples(audio, data, part);
    } else {
      const end = data.scale === 1 ? withNext(durationSamples) : durationSamples;
      peaks = extractPeaks(data, data.scale, mono, offsetSamples, end);
    }
    return isBars ? { peaks } : { peaks, segments };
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

  /** The buffer's generated peaks: those there are, else those of the job in progress, else of a new one. */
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
        scale: this._scale,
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
