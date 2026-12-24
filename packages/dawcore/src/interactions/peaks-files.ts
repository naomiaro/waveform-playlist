/**
 * What `<daw-editor>` knows about the peaks files (`.dat`, `peaks-src`) of its
 * clips: the one owner of a file's data, of its channel count and of the
 * preview drawn from it while the clip loads. `PeakPipeline` makes and cuts
 * the audio's peaks and asks this owner for a buffer's file channels.
 *
 * A file's record is kept by clip id while its clip loads (the data, drawn in
 * the placeholder box, and the channels, which give the clip's rows at any
 * rate), and by audio buffer once the clip has its audio: the channels then
 * count for every clip of that buffer (a split's halves), as long as the
 * buffer lives. The arrival of the audio moves the record (`adopt`), and a
 * file that arrives after the audio is recorded by buffer at once (`request`),
 * so both orders count. A clip the editor no longer holds takes both its file
 * and its preview with it (`forget`). The file a clip from `addClip()` names
 * is kept here too, until its audio arrives (`remember`).
 */
import { drawnChannelCount, isLoadingClip, sourceLabel } from '@waveform-playlist/core';
import type { LoadingClip, PeakData, Peaks, ClipId } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import type WaveformData from 'waveform-data';
import { extractPeaks } from '../workers/waveformDataUtils';
import { isAbortError } from './abort';

/** The editor's side of the owner. */
export interface PeaksFilesHost {
  readonly mono: boolean;
  /** The zoom a preview is cut at (tick-derived in beats mode). */
  readonly renderSamplesPerPixel: number;
  /** The context the files' rate is checked against (throws without an adapter). */
  readonly audioContext: { readonly sampleRate: number };
  /** The arrangement played now, whose clips the files belong to. */
  readonly _arrangement: Pick<Arrangement, 'getTracks'>;
  /** Fetch a peaks file (deduplicated, aborted by a swap or a disconnect). */
  _fetchPeaks(src: string): Promise<WaveformData>;
  _raiseZoomFloor(scale: number): void;
  _recomputeDuration(): void;
  /**
   * A file arrived after its clip's audio and now counts for `buffer`: the
   * peaks of every clip drawn from it are cut again with the rows they have.
   */
  _peaksFileCountedLate(buffer: AudioBuffer): void;
  requestUpdate(): void;
}

/** The file of a clip still loading: its channels, and its data when drawable. */
interface LoadingFile {
  readonly channels: number;
  readonly data?: WaveformData;
}

/** After decode the preview belongs to this buffer, even if the clip keeps its id. */
interface Preview {
  readonly peaks: PeakData;
  readonly buffer?: AudioBuffer;
}

/**
 * The rows of a clip drawn with `count` channels: its peaks' channels, an
 * empty row for each one not there yet.
 */
export function drawnRows(count: number, peaks: readonly Peaks[] | undefined): Peaks[] {
  return Array.from({ length: count }, (_, i) => peaks?.[i] ?? new Int16Array(0));
}

export class PeaksFiles {
  private readonly _host: PeaksFilesHost;
  /** The files of clips still loading, by clip id. */
  private _loading = new Map<string, LoadingFile>();
  /** The `src` and `peaksSrc` of clips from `addClip()`, by clip id (`remember`). */
  private _remembered = new Map<string, { readonly src: unknown; readonly peaksSrc: string }>();
  /** The channels of the file of a loaded clip's audio, by buffer. */
  private _channelsByBuffer = new WeakMap<AudioBuffer, number>();
  /**
   * The peaks drawn for a clip still loading, by clip id: a cut of its file's
   * data at the current zoom and `mono`. Kept after the audio arrives until
   * the clip's own peaks are made (`dropPreviews`).
   */
  private _previews: ReadonlyMap<string, Preview> = new Map();

  constructor(host: PeaksFilesHost) {
    this._host = host;
  }

  /** The preview drawn for a clip, undefined when it has none. */
  preview(clipId: ClipId): PeakData | undefined {
    return this._previews.get(clipId)?.peaks;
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

  /** A file cut for a loading clip, or for a slice of a decoded buffer. */
  setPreview(clipId: ClipId, peaks: PeakData, buffer?: AudioBuffer): void {
    this._setPreviews(new Map(this._previews).set(clipId, { peaks, buffer }));
  }

  /** The drawable data of a loading clip's file (what its length is read from). */
  loadingData(clipId: ClipId): WaveformData | undefined {
    return this._loading.get(clipId)?.data;
  }

  /** An undo or a swap can temporarily take a loading clip out of the view. */
  private *_activeFiles(): Iterable<[LoadingClip, WaveformData]> {
    if (this._loading.size === 0) return;
    for (const track of this._host._arrangement.getTracks()) {
      for (const clip of track.clips) {
        const data = this.loadingData(clip.id);
        if (data && isLoadingClip(clip)) yield [clip, data];
      }
    }
  }

  /** The coarsest file still in use by a loading clip in the current arrangement. */
  loadingScale(): number {
    let scale = 0;
    for (const [, data] of this._activeFiles()) scale = Math.max(scale, data.scale);
    return scale;
  }

  /** The channels of the file of a buffer's clips, at any rate; undefined when none. */
  channelsOf(buffer: AudioBuffer): number | undefined {
    return this._channelsByBuffer.get(buffer);
  }

  /** How many channels a clip still loading is drawn with (core's `drawnChannelCount`). */
  loadingDrawnChannels(clipId: ClipId, mono: boolean): number {
    return drawnChannelCount({ mono, peaksChannels: this._loading.get(clipId)?.channels });
  }

  /**
   * Fetch a clip's file. While the clip loads, its channels give its rows
   * and, at the context's rate, its data is cut into the preview, which is
   * drawn until the clip's own peaks are made, after its audio arrived (an
   * editor-only cache, not the arrangement: writing the clip after it entered
   * would be an undo step). After the audio, its channels count for the
   * buffer and the buffer's clips are cut again; its data is not drawn: the
   * worker's is.
   */
  async request(clipId: ClipId, peaksSrc: string): Promise<void> {
    const resolved = await this._resolve(peaksSrc);
    if (!resolved) return;
    const { waveformData, drawable } = resolved;
    const clip = this._host._arrangement
      .getTracks()
      .flatMap((t) => t.clips)
      .find((c) => c.id === clipId);
    if (!clip) return;
    if (!isLoadingClip(clip)) {
      if (clip.audioBuffer) {
        this._channelsByBuffer.set(clip.audioBuffer, waveformData.channels);
        this._host._peaksFileCountedLate(clip.audioBuffer);
      }
      return;
    }
    const channels = waveformData.channels;
    if (!drawable) {
      // A file at another rate keeps the data an earlier request drew.
      this._loading.set(clipId, { ...this._loading.get(clipId), channels });
      this._host.requestUpdate();
      return;
    }
    const preview = this._cut(clip, waveformData);
    this._loading.set(clipId, { channels, data: waveformData });
    this.setPreview(clipId, preview);
    this._host._raiseZoomFloor(waveformData.scale);
    this._host._recomputeDuration();
  }

  /**
   * The clip's audio arrived: its file's channels now count for the buffer,
   * and the file's data is returned for the zooms it reaches when it is
   * at the buffer's rate (an adapter swapped while the
   * clip loaded leaves audio decoded at the old context's rate). The preview
   * stays until the clip's peaks are made.
   */
  adopt(clipId: ClipId, buffer: AudioBuffer): WaveformData | undefined {
    this._remembered.delete(clipId);
    const file = this._loading.get(clipId);
    if (!file) return undefined;
    this._loading.delete(clipId);
    this._channelsByBuffer.set(buffer, file.channels);
    const preview = this.preview(clipId);
    if (preview) this.setPreview(clipId, preview, buffer);
    return file.data && file.data.sample_rate === buffer.sampleRate ? file.data : undefined;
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

  /** The previews of these clips go when their own peaks are made. */
  dropPreviews(clipIds: Iterable<ClipId>): void {
    const ids = [...clipIds].filter((id) => this._previews.has(id));
    if (ids.length === 0) return;
    const next = new Map(this._previews);
    for (const id of ids) next.delete(id);
    this._setPreviews(next);
  }

  /**
   * Keep adopted previews only for their own audio. A loading clip can
   * return on an undo or swap at a different zoom. Keep its file while
   * away and cut a fresh preview when it returns.
   */
  syncPreviews(buffers: ReadonlyMap<string, AudioBuffer>): void {
    if (!this._previews.size && !this._loading.size) return;
    const next = new Map<string, Preview>();
    for (const [id, preview] of this._previews) {
      if (preview.buffer && preview.buffer === buffers.get(id)) next.set(id, preview);
    }
    for (const [clip, data] of this._activeFiles()) {
      next.set(clip.id, this._previews.get(clip.id) ?? { peaks: this._cut(clip, data) });
    }
    this._previews = next;
  }

  /** A change of zoom or `mono` needs a new cut of every active loading file. */
  recut(): void {
    let next: Map<string, Preview> | undefined;
    for (const [clip, data] of this._activeFiles()) {
      next ??= new Map(this._previews);
      next.set(clip.id, { peaks: this._cut(clip, data) });
    }
    if (next) this._setPreviews(next);
  }

  private _setPreviews(next: ReadonlyMap<string, Preview>): void {
    this._previews = next;
    this._host.requestUpdate();
  }

  /** A loading clip's preview at the current zoom and `mono`, from its file's data. */
  private _cut(
    clip: { readonly offset?: number; readonly duration?: number },
    waveformData: WaveformData
  ): PeakData {
    const rate = waveformData.sample_rate;
    const offset = clip.offset ?? 0;
    const seconds = clip.duration ?? Math.max(0, waveformData.duration - offset);
    return extractPeaks(
      waveformData,
      Math.max(this._host.renderSamplesPerPixel, waveformData.scale),
      this._host.mono,
      Math.round(offset * rate),
      Math.round(seconds * rate)
    );
  }

  /**
   * Fetch a file and check its rate against the context: drawable at the
   * context's rate; at another, warned and not drawn, but its channels count
   * (as in the React editor). Null when the fetch failed (warned) or was
   * aborted (a swap: nothing failed).
   */
  private async _resolve(
    peaksSrc: string
  ): Promise<{ waveformData: WaveformData; drawable: boolean } | null> {
    try {
      const wd = await this._host._fetchPeaks(peaksSrc);
      const contextRate = this._host.audioContext.sampleRate;
      if (wd.sample_rate === contextRate) return { waveformData: wd, drawable: true };
      console.warn(
        '[dawcore] Pre-computed peaks at ' +
          wd.sample_rate +
          ' Hz do not match AudioContext at ' +
          contextRate +
          ' Hz — ignoring ' +
          sourceLabel(peaksSrc) +
          ', generating from audio'
      );
      return { waveformData: wd, drawable: false };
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
