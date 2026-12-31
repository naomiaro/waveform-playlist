/**
 * What `<daw-editor>` knows about the peaks files (`.dat`, `peaks-src`) of its
 * clips, and what a clip still loading is drawn from: its own `waveformData`
 * (#1262), else its file. The one owner of a file's data and of the preview
 * drawn from it while the clip loads, at any sample rate.
 *
 * A file belongs to one load of a clip, never to its id alone: a clip element
 * put back into the page keeps its id and gets new audio, maybe from another
 * file. While the clip loads, its file is known by the clip's id and `src`
 * (`OwedFile`), with the data once it has come. Once the clip has its audio,
 * it is known by that audio, and `PeakPipeline` holds the data by audio buffer:
 * it then counts for every clip of that buffer (a split's halves), as long as
 * the buffer lives. The arrival of the audio moves it (`adopt`), and a file
 * that arrives after the audio goes there at once (`request`), so both orders
 * draw the same. A clip the editor no longer holds takes the data and its
 * preview with it (`forget`). The file a clip from `addClip()` names is kept
 * here too, until its audio arrives (`remember`).
 *
 * A file is owed from its request until it counts for the audio or has failed.
 * An interrupted fetch (a disconnect, a swap) is neither: the audio goes on
 * waiting, and the file is asked for again (`requestOwed`). It does not keep
 * the audio: once no clip and no undo step has it, the file is owed to nothing.
 */
import {
  clipSourceSamples,
  drawnChannelCount,
  isLoadingClip,
  loadingClipSpan,
  peaksReachZoom,
  sourceLabel,
  usableWaveformData,
} from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  AudioClip,
  ClipTrack,
  LoadingClip,
  TrackClip,
  PeakData,
  ClipId,
} from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import type WaveformData from 'waveform-data';
import { BLANK_PEAKS } from '../workers/coarsePeaks';
import { cutPeaks, exactZoomView } from '../workers/waveformDataUtils';
import type { PeaksSource } from '../workers/peaksSource';
import { isAbortError } from './abort';

/** The editor's side of the owner. */
export interface PeaksFilesHost {
  readonly mono: boolean;
  readonly regeneratePeaks: boolean;
  /** The zoom a preview is cut at (on even bars, `_exactSpp` rounded up). */
  readonly renderSamplesPerPixel: number;
  /** The zoom that was rounded up to it. */
  readonly _exactSpp: number;
  /** The rate that zoom counts samples at. */
  readonly effectiveSampleRate: number;
  /** The context the files' rate is checked against (throws without an adapter). */
  readonly audioContext: { readonly sampleRate: number };
  /** The arrangement played now, whose clips the files belong to. */
  readonly _arrangement: Pick<Arrangement, 'getTracks'>;
  /** Fetch a peaks file (deduplicated, aborted by a swap or a disconnect: `interrupt`). */
  _fetchPeaks(src: string): Promise<WaveformData>;
  /** The width of the box a clip of these times is drawn in, at a zoom. */
  _clipWidth(clip: Pick<TrackClip, 'start' | 'duration'>, samplesPerPixel: number): number;
  _recomputeDuration(): void;
  /**
   * A file arrived after its clip's audio and now counts for `buffer`: the
   * peaks of every clip drawn from it are cut again with the rows they have.
   */
  _peaksFileCountedLate(buffer: AudioBuffer, waveformData: WaveformData): void;
  /** A file failed: nothing waits for it now. */
  _peaksFileFailed(): void;
  /** A clip is blank: its given peaks end before the zoom, with nothing else to come. */
  _warnCoarsePeaks(given: WaveformData, clipId: ClipId, hasAudio: boolean): void;
  requestUpdate(): void;
}

/**
 * After decode the preview belongs to this source, even if the clip keeps its
 * id; while loading, to the clip it was cut for.
 */
interface Preview {
  readonly peaks: PeakData;
  readonly source?: PeaksSource;
  readonly cutFor?: LoadingClip;
}

type Clip = TrackClip | LoadingClip;

/** One load of a clip: another clip can have its id. */
type ClipLoad = Pick<AudioClip, 'id' | 'src'>;

/** A file asked for that has neither counted for its audio nor failed. */
interface OwedFile {
  readonly peaksSrc: string;
  /** The clip that names it. */
  readonly clip: ClipLoad;
  /**
   * Its audio, once that is there: a clip of it can outlive the one that named
   * the file. Held weakly: the clips in the tracks and in the undo steps keep
   * it, and without them nothing can ask for the file.
   */
  readonly audio?: WeakRef<AudioBuffer>;
  /** Its latest request, until it is answered or interrupted. */
  readonly request?: symbol;
  /** Its data, when that came before the audio. */
  readonly data?: WaveformData;
}

const isSameLoad = (a: ClipLoad, b: ClipLoad) => a.id === b.id && a.src === b.src;

const loadedAudio = (clip: Clip): AudioBuffer | undefined =>
  isLoadingClip(clip) ? undefined : clip.audioBuffer;

export class PeaksFiles {
  private readonly _host: PeaksFilesHost;
  /**
   * The files owed: at most one for each load of a clip, and one for each
   * audio and the clip that named the file for it.
   */
  private _owed: readonly OwedFile[] = [];
  /** Audio that was there before its file (`hold`). */
  private readonly _held = new WeakSet<AudioBuffer>();
  /** The `src` and `peaksSrc` of clips from `addClip()`, by clip id (`remember`). */
  private _remembered = new Map<string, { readonly src: unknown; readonly peaksSrc: string }>();
  /**
   * The peaks drawn for a clip still loading, by clip id: a cut of its file's
   * data at the current zoom and `mono`. Kept after the audio arrives until
   * the clip has its peaks (`dropPreviews`).
   */
  private _previews: ReadonlyMap<string, Preview> = new Map();

  constructor(host: PeaksFilesHost) {
    this._host = host;
  }

  /** The preview drawn for a clip, undefined when it has none. */
  preview(clipId: ClipId): PeakData | undefined {
    return this._previews.get(clipId)?.peaks;
  }

  /**
   * The audio whose peaks file is owed: whether it needs the worker is not known
   * yet. The file counts for every clip of the audio, so each of them waits (a
   * split's halves, also when the clip that named the file has gone).
   */
  awaitedAudio(tracks: readonly ClipTrack[]): ReadonlySet<AudioBuffer> {
    this._bindAudio(tracks);
    return new Set(this._owed.flatMap(({ audio }) => audio?.deref() ?? []));
  }

  /**
   * A clip whose file is owed has its audio: the file is owed to that audio from
   * now on. It takes the place of one this clip named before for the same audio.
   */
  private _bindAudio(tracks: readonly Pick<ArrangementTrack, 'clips'>[]): void {
    if (this._owed.every(({ audio }) => audio)) return;
    for (const clip of tracks.flatMap((track): readonly Clip[] => track.clips)) {
      const audio = loadedAudio(clip);
      const owed = audio && this._owedToLoading(clip);
      if (!owed || owed.data) continue; // data that is there is for `adopt`
      const others = this._owedBesides(clip, audio);
      this._owed = [...others, { ...owed, audio: new WeakRef(audio) }];
    }
  }

  /** The file owed to a clip whose audio is not known here yet. */
  private _owedToLoading(clip: ClipLoad): OwedFile | undefined {
    return this._owed.find((owed) => !owed.audio && isSameLoad(owed.clip, clip));
  }

  /**
   * The files owed without the one of this load, the one this clip named for
   * `audio`, and those whose audio is gone.
   */
  private _owedBesides(clip: ClipLoad, audio?: AudioBuffer): readonly OwedFile[] {
    return this._owed.filter((owed) => {
      if (!owed.audio) return !isSameLoad(owed.clip, clip);
      const itsAudio = owed.audio.deref();
      return itsAudio !== undefined && (itsAudio !== audio || owed.clip.id !== clip.id);
    });
  }

  private _replaceOwed(owed: OwedFile, next?: OwedFile): void {
    this._owed = this._owed.flatMap((other) => (other === owed ? (next ?? []) : other));
  }

  /** The fetches were aborted: their files are still owed. */
  interrupt(): void {
    this._owed = this._owed.map((owed) => ({ ...owed, request: undefined }));
  }

  /** Whether a request for a loading clip's file runs. */
  isAskedFor(clip: ClipLoad): boolean {
    return this._owedToLoading(clip)?.request !== undefined;
  }

  /** Ask for the owed files that a clip on the page needs and no request brings. */
  requestOwed(): void {
    if (this._owed.length === 0) return;
    const clips = this._host._arrangement.getTracks().flatMap((track) => track.clips);
    for (const owed of this._owed) {
      if (owed.request || owed.data) continue;
      const audio = owed.audio?.deref();
      if (owed.audio && !audio) continue; // gone, with every clip of it
      const isNeeded = clips.some((clip) =>
        audio ? loadedAudio(clip) === audio : isSameLoad(owed.clip, clip)
      );
      if (isNeeded) this._fetch(owed);
    }
  }

  /** This audio, there already, waits for the file of one of its clips. */
  hold(audio: AudioBuffer): void {
    this._held.add(audio);
  }

  /** Whether this audio waited for a file, also when the file has come or failed since. */
  hasWaited(audio: AudioBuffer): boolean {
    return this._held.has(audio);
  }

  hasPreview(clipId: ClipId): boolean {
    return this._previews.has(clipId);
  }

  /**
   * Keep the file a clip from `addClip()` names until its audio arrives: a
   * disconnect aborts the fetch, and no element or take record names the file
   * for the reconnect that asks again (#1316). A removal keeps it (`forget`
   * too): an Undo can bring the clip back, still loading.
   */
  remember(clipId: ClipId, src: unknown, peaksSrc: string): void {
    this._remembered.set(clipId, { src, peaksSrc });
  }

  /** The file `remember` kept for a clip, undefined for none or for another `src`. */
  rememberedSrc(clip: { readonly id: ClipId; readonly src?: unknown }): string | undefined {
    const kept = this._remembered.get(clip.id);
    return kept && kept.src === clip.src ? kept.peaksSrc : undefined;
  }

  /** Given peaks cut for a slice of a loaded clip's source, drawn until the worker's are there. */
  setPreview(clipId: ClipId, peaks: PeakData, source: PeaksSource): void {
    this._setPreviews(new Map(this._previews).set(clipId, { peaks, source }));
  }

  /** The data of a loading clip's file. */
  loadingData(clip: ClipLoad): WaveformData | undefined {
    return this._owedToLoading(clip)?.data;
  }

  /** What a loading clip is drawn from: its own `waveformData`, else its file's data. */
  private _drawnFrom(clip: LoadingClip): WaveformData | undefined {
    return (usableWaveformData(clip) as WaveformData | undefined) ?? this.loadingData(clip);
  }

  /**
   * How long a loading clip is drawn, null when unknown: core's
   * `loadingClipSpan`, as in the React editor and in the engine's collisions.
   * Neither of them knows of a file: it gives the length of a clip that has no
   * duration and no usable peaks of its own.
   */
  loadingSeconds(clip: LoadingClip): number | null {
    const hasOwnLength = clip.duration != null || usableWaveformData(clip) !== undefined;
    const file = hasOwnLength ? undefined : this.loadingData(clip);
    const span = loadingClipSpan(file ? ({ ...clip, waveformData: file } as LoadingClip) : clip);
    return span && span.end !== null ? span.end - span.start : null;
  }

  /** An undo or a swap can temporarily take a loading clip out of the view. */
  private *_activeFiles(): Iterable<[LoadingClip, WaveformData]> {
    for (const track of this._host._arrangement.getTracks()) {
      for (const clip of track.clips) {
        const data = isLoadingClip(clip) ? this._drawnFrom(clip) : undefined;
        if (data) yield [clip as LoadingClip, data];
      }
    }
  }

  /** How many channels a clip still loading is drawn with (core's `drawnChannelCount`). */
  loadingDrawnChannels(
    clip: Pick<AudioClip, 'id' | 'src' | 'waveformData'>,
    mono: boolean
  ): number {
    const peaksChannels = (usableWaveformData(clip) ?? this.loadingData(clip))?.channels;
    return drawnChannelCount({ mono, peaksChannels });
  }

  /**
   * Fetch a clip's file. While the clip loads, it is cut into the preview,
   * which is drawn until the loaded clip has its peaks (an editor-only cache,
   * not the arrangement: writing the clip after it entered would be an undo
   * step). After the audio, it counts for the buffer, and the buffer's clips
   * are cut again. An empty `peaksSrc` is a clip that names none, also when it
   * was in the page before with one.
   */
  async request(clip: ClipLoad, peaksSrc: string): Promise<void> {
    if (!peaksSrc) {
      this._owed = this._owedBesides(clip);
      return;
    }
    const owed: OwedFile = { peaksSrc, clip: { id: clip.id, src: clip.src } };
    this._owed = [...this._owedBesides(clip), owed];
    await this._fetch(owed);
  }

  private async _fetch(asked: OwedFile): Promise<void> {
    const request = Symbol(asked.peaksSrc);
    this._replaceOwed(asked, { ...asked, request });
    const data = await this._resolve(asked.peaksSrc);
    const tracks = this._host._arrangement.getTracks();
    this._bindAudio(tracks);
    const owed = this._owed.find((other) => other.request === request);
    if (!owed) return; // interrupted, or asked for again meanwhile
    if (!data) {
      this._replaceOwed(owed);
      this._host._peaksFileFailed();
      return;
    }
    if (owed.audio) {
      this._replaceOwed(owed);
      const audio = owed.audio.deref();
      if (audio) this._host._peaksFileCountedLate(audio, data);
      return;
    }
    // Owed until the audio is there: without its clip the data is not kept.
    const clip = tracks
      .flatMap((track) => track.clips)
      .filter(isLoadingClip)
      .find((other) => isSameLoad(owed.clip, other));
    this._replaceOwed(owed, { ...owed, request: undefined, data: clip && data });
    if (!clip) return;
    const preview = this._previewOf(clip, this._drawnFrom(clip) ?? data);
    this._setPreviews(new Map(this._previews).set(clip.id, preview));
    this._host._recomputeDuration();
  }

  /**
   * The clip's audio arrived: its file's data is returned, to count for the
   * audio from now on. The preview stays, for `source`, until the clip has its
   * peaks.
   */
  adopt(clip: Pick<AudioClip, 'id' | 'src' | 'audioBuffer'>, source: PeaksSource) {
    this._remembered.delete(clip.id);
    const file = this._owedToLoading(clip)?.data;
    if (!file) return undefined;
    this._owed = this._owedBesides(clip, clip.audioBuffer);
    const preview = this.preview(clip.id);
    if (preview) this.setPreview(clip.id, preview, source);
    return file;
  }

  /**
   * The editor no longer holds these clips: their files and previews go. A
   * clip of the same id that comes back fetches its file again (a preview left
   * here would be drawn for it at once, cut at the old zoom, and would stop
   * the fetch a reconnect asks for).
   */
  forget(clipIds: Iterable<ClipId>): void {
    const ids = new Set(clipIds);
    this._owed = this._owed.map((owed) =>
      ids.has(owed.clip.id) ? { ...owed, data: undefined } : owed
    );
    this.dropPreviews(ids);
  }

  /** The previews of these clips go when their peaks are there. */
  dropPreviews(clipIds: Iterable<ClipId>): void {
    const ids = [...clipIds].filter((id) => this._previews.has(id));
    if (ids.length === 0) return;
    const next = new Map(this._previews);
    for (const id of ids) next.delete(id);
    this._setPreviews(next);
  }

  /**
   * Keep adopted previews only for their own source. A loading clip can
   * return on an undo or swap at a different zoom, or change (a trim, other
   * `waveformData`). Keep its file while away and cut a fresh preview then.
   */
  syncPreviews(sources: ReadonlyMap<string, PeaksSource>): void {
    const next = new Map<string, Preview>();
    for (const [id, preview] of this._previews) {
      if (preview.source && preview.source === sources.get(id)) next.set(id, preview);
    }
    for (const [clip, data] of this._activeFiles()) {
      const kept = this._previews.get(clip.id);
      next.set(clip.id, kept?.cutFor === clip ? kept : this._previewOf(clip, data));
    }
    this._previews = next;
  }

  /** A change of zoom or `mono` needs a new cut of every active loading file. */
  recut(): void {
    let next: Map<string, Preview> | undefined;
    for (const [clip, data] of this._activeFiles()) {
      next ??= new Map(this._previews);
      next.set(clip.id, this._previewOf(clip, data));
    }
    if (next) this._setPreviews(next);
  }

  private _setPreviews(next: ReadonlyMap<string, Preview>): void {
    this._previews = next;
    this._host.requestUpdate();
  }

  /** A loading clip's preview at the current zoom and `mono`, cut from its data:
   *  blank for a clip of unknown length, which has no box (its times can be
   *  no numbers, which no cut takes), and at a zoom the data does not reach. */
  private _previewOf(clip: LoadingClip, data: WaveformData): Preview {
    const duration = this.loadingSeconds(clip);
    if (duration === null) return { peaks: BLANK_PEAKS, cutFor: clip };
    const { renderSamplesPerPixel, effectiveSampleRate } = this._host;
    if (!peaksReachZoom(data, renderSamplesPerPixel, effectiveSampleRate)) {
      if (!this._host.regeneratePeaks) this._host._warnCoarsePeaks(data, clip.id, true);
      return { peaks: BLANK_PEAKS, cutFor: clip };
    }
    try {
      return { peaks: this._cut(clip, data, duration), cutFor: clip };
    } catch (err) {
      // Data an app made by hand, with no `slice()`: only this clip is blank.
      console.warn(
        '[dawcore] Failed to extract peaks from waveformData of clip ' +
          clip.id +
          ': ' +
          String(err)
      );
      return { peaks: BLANK_PEAKS, cutFor: clip };
    }
  }

  private _cut(clip: LoadingClip, data: WaveformData, duration: number): PeakData {
    const { mono, renderSamplesPerPixel: samplesPerPixel, effectiveSampleRate } = this._host;
    const times = { start: clip.start ?? 0, offset: clip.offset ?? 0, duration };
    const { offsetSamples, durationSamples } = clipSourceSamples(times, data.sample_rate);
    return cutPeaks(
      data,
      {
        ...exactZoomView(samplesPerPixel, this._host._exactSpp),
        viewRate: effectiveSampleRate,
        mono,
        width: () => this._host._clipWidth(times, samplesPerPixel),
      },
      offsetSamples,
      durationSamples
    );
  }

  /**
   * Fetch a file. At another rate than the context's it is drawn scaled, as in
   * the React editor, with a warning. Null when the fetch failed or gave no
   * peaks (warned), or was aborted (a swap: nothing failed).
   */
  private async _resolve(peaksSrc: string): Promise<WaveformData | null> {
    try {
      const wd = await this._host._fetchPeaks(peaksSrc);
      if (!usableWaveformData({ waveformData: wd })) {
        throw new Error('it holds no peaks that can be drawn');
      }
      const contextRate = this._host.audioContext.sampleRate;
      if (wd.sample_rate === contextRate) return wd;
      console.warn(
        '[dawcore] Pre-computed peaks at ' +
          wd.sample_rate +
          ' Hz do not match AudioContext at ' +
          contextRate +
          ' Hz — drawing ' +
          sourceLabel(peaksSrc) +
          ' scaled to its clips (regenerate-peaks replaces them with peaks generated from the audio)'
      );
      return wd;
    } catch (err) {
      if (isAbortError(err)) return null;
      console.warn(
        '[dawcore] Failed to load peaks from ' +
          sourceLabel(peaksSrc) +
          ': ' +
          String(err) +
          ' — falling back to AudioBuffer generation'
      );
      return null;
    }
  }
}
