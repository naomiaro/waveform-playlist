/**
 * What `<daw-editor>` knows about the peaks files (`.dat`, `peaks-src`) of its
 * clips, and what a clip still loading is drawn from: its own `waveformData`
 * (#1262), else its file. The one owner of a file's data and of the preview
 * drawn from it while the clip loads, at any sample rate.
 *
 * A file's data is kept by clip id while its clip loads. Once the clip has its
 * audio, `PeakPipeline` holds it by audio buffer: it then counts for every clip
 * of that buffer (a split's halves), as long as the buffer lives. The arrival
 * of the audio moves it (`adopt`), and a file that arrives after the audio goes
 * there at once (`request`), so both orders draw the same. A clip the editor no
 * longer holds takes both its file and its preview with it (`forget`). The file
 * a clip from `addClip()` names is kept here too, until its audio arrives
 * (`remember`).
 *
 * A file is owed from its request until it counts for the audio or has failed.
 * An interrupted fetch (a disconnect, a swap) is neither: the audio goes on
 * waiting, and the file is asked for again (`requestOwed`).
 */
import {
  clipSourceSamples,
  drawnChannelCount,
  isLoadingClip,
  loadingClipSpan,
  peaksReachZoom,
  sourceLabel,
} from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, LoadingClip, PeakData, ClipId } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import type WaveformData from 'waveform-data';
import { BLANK_PEAKS } from '../workers/coarsePeaks';
import { cutPeaks, exactZoomView } from '../workers/waveformDataUtils';
import { usableWaveformData, type PeaksSource } from '../workers/peaksSource';
import { isAbortError } from './abort';

/** The editor's side of the owner. */
export interface PeaksFilesHost {
  readonly mono: boolean;
  readonly regeneratePeaks: boolean;
  /** The zoom a preview is cut at (tick-derived in beats mode). */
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
  _clipWidth(clip: Pick<AudioClip, 'start' | 'duration'>, samplesPerPixel: number): number;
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

/** A file asked for that has neither counted for its audio nor failed. */
interface OwedFile {
  readonly peaksSrc: string;
  /** The `src` of the loading clip that names it: another clip can have its id. */
  readonly src?: unknown;
  /** Its audio, once that is there: a clip of it can outlive the one that named the file. */
  readonly audio?: AudioBuffer;
  /** Its latest request, until it is answered or interrupted. */
  readonly request?: symbol;
}

const loadedAudio = (clip: AudioClip | LoadingClip): AudioBuffer | undefined =>
  isLoadingClip(clip) ? undefined : clip.audioBuffer;

export class PeaksFiles {
  private readonly _host: PeaksFilesHost;
  /** The files of clips still loading, by clip id. */
  private _loading = new Map<string, WaveformData>();
  /** The files owed, by the id of the clip that names them. */
  private readonly _owed = new Map<string, OwedFile>();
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
    if (this._owed.size === 0) return new Set();
    for (const clip of tracks.flatMap((track) => track.clips)) {
      const owed = this._owed.get(clip.id);
      const audio = loadedAudio(clip);
      if (owed && audio && !owed.audio) this._owed.set(clip.id, { ...owed, audio });
    }
    return new Set([...this._owed.values()].flatMap(({ audio }) => audio ?? []));
  }

  /** The fetches were aborted: their files are still owed. */
  interrupt(): void {
    for (const [id, owed] of this._owed) this._owed.set(id, { ...owed, request: undefined });
  }

  /** Whether a request for a clip's file runs. */
  isAskedFor(clipId: ClipId): boolean {
    return this._owed.get(clipId)?.request !== undefined;
  }

  /** Ask for the owed files that a clip on the page needs and no request brings. */
  requestOwed(): void {
    if (this._owed.size === 0) return;
    const clips = this._host._arrangement.getTracks().flatMap((track) => track.clips);
    for (const [id, { peaksSrc, src, audio, request }] of [...this._owed]) {
      if (request || this._loading.has(id)) continue;
      const isNeeded = clips.some((c) =>
        isLoadingClip(c)
          ? c.id === id && c.src === src
          : audio
            ? c.audioBuffer === audio
            : c.id === id
      );
      if (isNeeded) this.request(id, peaksSrc);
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
  loadingData(clipId: ClipId): WaveformData | undefined {
    return this._loading.get(clipId);
  }

  /** What a loading clip is drawn from: its own `waveformData`, else its file's data. */
  private _drawnFrom(clip: LoadingClip): WaveformData | undefined {
    return usableWaveformData(clip) ?? this.loadingData(clip.id);
  }

  /**
   * How long a loading clip is drawn, null when unknown. With peaks of its own
   * that is core's `loadingClipSpan`, as in the React editor and in the
   * engine's collisions, neither of which knows of a file: with one, its
   * duration, else what the file covers.
   */
  loadingSeconds(clip: LoadingClip): number | null {
    if (usableWaveformData(clip)) {
      const span = loadingClipSpan(clip);
      return span && span.end !== null ? span.end - span.start : null;
    }
    if (clip.duration != null && clip.duration > 0) return clip.duration;
    const file = this.loadingData(clip.id);
    const seconds = file ? file.duration - (clip.offset ?? 0) : 0;
    return seconds > 0 ? seconds : null;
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
  loadingDrawnChannels(clip: Pick<LoadingClip, 'id' | 'waveformData'>, mono: boolean): number {
    const peaksChannels = (usableWaveformData(clip) ?? this.loadingData(clip.id))?.channels;
    return drawnChannelCount({ mono, peaksChannels });
  }

  private _clipOf(clipId: ClipId): AudioClip | LoadingClip | undefined {
    const tracks = this._host._arrangement.getTracks();
    return tracks.flatMap((track) => track.clips).find((clip) => clip.id === clipId);
  }

  /**
   * Fetch a clip's file. While the clip loads, it is cut into the preview,
   * which is drawn until the loaded clip has its peaks (an editor-only cache,
   * not the arrangement: writing the clip after it entered would be an undo
   * step). After the audio, it counts for the buffer, and the buffer's clips
   * are cut again.
   */
  async request(clipId: ClipId, peaksSrc: string): Promise<void> {
    const request = Symbol(peaksSrc);
    const named = this._clipOf(clipId);
    const before = this._owed.get(clipId);
    const src = named && isLoadingClip(named) ? named.src : before?.src;
    this._owed.set(clipId, { ...before, peaksSrc, src, request });
    const waveformData = await this._resolve(peaksSrc);
    const owed = this._owed.get(clipId);
    if (owed?.request !== request) return; // interrupted, or asked for again meanwhile
    if (!waveformData) {
      this._owed.delete(clipId);
      this._host._peaksFileFailed();
      return;
    }
    const clip = this._clipOf(clipId);
    const audio = owed.audio ?? (clip && loadedAudio(clip));
    if (audio) {
      this._owed.delete(clipId);
      this._host._peaksFileCountedLate(audio, waveformData);
      return;
    }
    // Owed until the audio is there: without its clip the data is not kept.
    this._owed.set(clipId, { ...owed, request: undefined });
    if (!clip || !isLoadingClip(clip)) return;
    this._loading.set(clipId, waveformData);
    const data = this._drawnFrom(clip) ?? waveformData;
    this._setPreviews(new Map(this._previews).set(clipId, this._previewOf(clip, data)));
    this._host._recomputeDuration();
  }

  /**
   * The clip's audio arrived: its file's data is returned, to count for the
   * audio from now on. The preview stays, for `source`, until the clip has its
   * peaks.
   */
  adopt(clipId: ClipId, source: PeaksSource): WaveformData | undefined {
    this._remembered.delete(clipId);
    const file = this._loading.get(clipId);
    if (!file) return undefined;
    this._loading.delete(clipId);
    this._owed.delete(clipId);
    const preview = this.preview(clipId);
    if (preview) this.setPreview(clipId, preview, source);
    return file;
  }

  /**
   * The editor no longer holds these clips: their files and previews go. A
   * clip of the same id that comes back fetches its file again (a preview left
   * here would be drawn for it at once, cut at the old zoom, and would stop
   * the fetch a reconnect asks for).
   */
  forget(clipIds: Iterable<ClipId>): void {
    const ids = [...clipIds];
    for (const id of ids) this._loading.delete(id);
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
   *  blank at a zoom the data does not reach. */
  private _previewOf(clip: LoadingClip, data: WaveformData): Preview {
    const { mono, renderSamplesPerPixel: samplesPerPixel, effectiveSampleRate } = this._host;
    if (!peaksReachZoom(data, samplesPerPixel, effectiveSampleRate)) {
      if (!this._host.regeneratePeaks) this._host._warnCoarsePeaks(data, clip.id, true);
      return { peaks: BLANK_PEAKS, cutFor: clip };
    }
    const times = {
      start: clip.start ?? 0,
      offset: clip.offset ?? 0,
      duration: this.loadingSeconds(clip) ?? 0,
    };
    const { offsetSamples, durationSamples } = clipSourceSamples(times, data.sample_rate);
    const peaks = cutPeaks(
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
    return { peaks, cutFor: clip };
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
