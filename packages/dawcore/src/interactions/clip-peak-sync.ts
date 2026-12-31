import {
  clipEndUnits,
  clipSourceSamples,
  clipTimeUnits,
  sampleLineZoom,
  warnClipsWithNothingToDraw,
} from '@waveform-playlist/core';
import {
  MAX_PEAK_GENERATION_ATTEMPTS,
  peakGenerationFailureText,
} from '@waveform-playlist/worklets';
import type { TrackClip, ClipTrack, PeakData, ClipId } from '@waveform-playlist/core';
import type { PeakPipeline, PeakSlice } from '../workers/peakPipeline';
import {
  audioOf,
  ownPeaksOf,
  peaksSourceOf,
  sourceRateOf,
  type PeaksSource,
} from '../workers/peaksSource';
import type { PeaksFiles } from './peaks-files';

/** Host interface for clip peak synchronization. */
export interface ClipPeakSyncHost {
  /** Whether it is in the page: out of it, nothing would end a worker it starts. */
  readonly _inPage: boolean;
  /** The effective samplesPerPixel for rendering (on even bars, `_exactSpp` rounded up). */
  readonly renderSamplesPerPixel: number;
  /** The zoom that was rounded up to it. */
  readonly _exactSpp: number;
  readonly effectiveSampleRate: number;
  readonly mono: boolean;
  /** What each loaded clip's waveform is drawn from: its audio or its own peaks. */
  _clipSources: Map<string, PeaksSource>;
  _clipOffsets: Map<string, PeakSlice>;
  _peaksData: Map<string, PeakData>;
  readonly _peaksFiles: Pick<PeaksFiles, 'awaitedAudio' | 'hasPreview' | 'hold' | 'setPreview'>;
  _peakPipeline: PeakPipeline;
  /** Told when a clip has its peaks (a preview to drop). */
  _clipPeaksReady?(clipId: ClipId): void;
  /** Told when a generation has ended, also one whose clip has gone. */
  _peaksJobSettled?(): void;
}

/** A generation of a clip's peaks that has not settled: its source and the part of it. */
interface PeaksJob extends PeakSlice {
  readonly source: PeaksSource;
}

/** Keep the box's times with the slice. A new adapter can change the view rate. */
export function peakSlice(
  clip: Pick<TrackClip, 'start' | 'offset' | 'duration'>,
  sourceRate: number
): PeakSlice {
  const { start, offset, duration } = clip;
  return {
    ...clipSourceSamples(clip, sourceRate),
    timeline: { start, offset, duration },
  };
}

/**
 * Failures already warned, per audio buffer: the clips of one buffer all
 * receive its request's failure, and a worker that fails rejects the requests
 * of every buffer it holds with one reason, which is warned once per buffer.
 */
const warnedFailures = new WeakMap<AudioBuffer, WeakSet<object>>();

/** The generations in progress, by host and clip id. */
const running = new WeakMap<ClipPeakSyncHost, Map<string, PeaksJob>>();

/** The clips the page of each host was told of (core's `warnClipsWithNothingToDraw`). */
const toldNothingToDraw = new WeakMap<ClipPeakSyncHost, ReadonlySet<ClipId>>();

/** Another arrangement is played: its clips are told of, also under ids told of before. */
export function forgetToldClips(host: ClipPeakSyncHost): void {
  toldNothingToDraw.delete(host);
}

/** Cut one clip from its own peaks, its file or the worker's data at the current zoom. */
function cachedCut(
  host: ClipPeakSyncHost,
  clipId: ClipId,
  source: PeaksSource,
  slice: PeakSlice
): PeakData | undefined {
  return host._peakPipeline
    .reextractPeaks(
      new Map([[clipId, source]]),
      host.renderSamplesPerPixel,
      host.mono,
      new Map([[clipId, slice]])
    )
    .get(clipId);
}

/**
 * The peaks of a generation, at the current scale. When the zoom (or mono)
 * changed while they were being generated, the re-extraction the change made could
 * not reach a buffer whose data was not there yet, so they are cut again from
 * that data, now cached. So are peaks cut with other channels than the clip is
 * drawn with now: a `.dat` that arrived after the audio counted meanwhile, and
 * its re-cut came before them. Undefined when there is nothing to cut them
 * from: the real pipeline caches the data before the generation resolves, so
 * only a pipeline that keeps no data gives it, and the caller treats it as a
 * failure.
 */
function atCurrentScale(
  host: ClipPeakSyncHost,
  clipId: ClipId,
  job: PeaksJob,
  generated: { peaks: PeakData; samplesPerPixel: number; mono: boolean }
): PeakData | undefined {
  if (
    host.renderSamplesPerPixel === generated.samplesPerPixel &&
    host.mono === generated.mono &&
    generated.peaks.data.length === host._peakPipeline.drawnChannels(job.source, host.mono)
  ) {
    return generated.peaks;
  }
  return cachedCut(host, clipId, job.source, job);
}

/** The buffers whose generated peaks have reached their other clips, by host. */
const spread = new WeakMap<ClipPeakSyncHost, WeakSet<AudioBuffer>>();

/**
 * Cut the other clips of a buffer again when its first generated peaks are there.
 * A clip whose given peaks are at another rate asks for none while there is no
 * adapter, and gets those another clip of its buffer asked for, as in the React
 * editor. A clip that needs the worker has a generation of its own to land, or
 * waits for its peaks file. Once per buffer: later cuts find the peaks there.
 */
function spreadGenerated(host: ClipPeakSyncHost, audio: AudioBuffer): void {
  let done = spread.get(host);
  if (!done) spread.set(host, (done = new WeakSet()));
  if (done.has(audio)) return;
  done.add(audio);
  const peaks = new Map(host._peaksData);
  const cutAgain: ClipId[] = [];
  for (const [clipId, source] of host._clipSources) {
    const slice = host._clipOffsets.get(clipId);
    if (audioOf(source) !== audio || !slice) continue;
    if (host._peakPipeline.needsWorker(source, host.renderSamplesPerPixel)) continue;
    const cut = cachedCut(host, clipId, source, slice);
    if (!cut) continue;
    peaks.set(clipId, cut);
    cutAgain.push(clipId);
  }
  if (cutAgain.length === 0) return;
  host._peaksData = peaks;
  for (const clipId of cutAgain) host._clipPeaksReady?.(clipId);
}

/** Forget the part so the next sync tries again. A clip that has peaks to draw
 *  asks for another try anyway, and needs the part to cut them on a zoom. */
function forgetPart(host: ClipPeakSyncHost, clipId: ClipId): void {
  if (host._peaksFiles.hasPreview(clipId)) return;
  const source = host._clipSources.get(clipId);
  if (source && host._peakPipeline.hasPeaks(source)) return;
  const offsets = new Map(host._clipOffsets);
  offsets.delete(clipId);
  host._clipOffsets = offsets;
}

/** Whether two parts of a source are the same, in the source's samples. */
function samePart(a: PeakSlice | undefined, b: PeakSlice): boolean {
  return (
    a !== undefined &&
    a.offsetSamples === b.offsetSamples &&
    a.durationSamples === b.durationSamples
  );
}

function samePlace(a: PeakSlice, b: PeakSlice): boolean {
  return (
    a.timeline !== undefined &&
    b.timeline !== undefined &&
    clipTimeUnits(a.timeline.start) === clipTimeUnits(b.timeline.start) &&
    clipEndUnits(a.timeline) === clipEndUnits(b.timeline)
  );
}

/** Whether the audio or the own peaks count samples at another rate than the view. */
function isMixedRate(source: PeaksSource, viewRate: number): boolean {
  const ownRate = ownPeaksOf(source)?.sample_rate;
  return sourceRateOf(source) !== viewRate || (ownRate !== undefined && ownRate !== viewRate);
}

function runningOf(host: ClipPeakSyncHost): Map<string, PeaksJob> {
  let jobs = running.get(host);
  if (!jobs) {
    jobs = new Map();
    running.set(host, jobs);
  }
  return jobs;
}

/**
 * Forgets the generations in progress, when the editor ends its peaks worker
 * (a disconnect): what they were making is cancelled, so the next sync, at a
 * reconnect in the same task too, makes those peaks again. Cleared in place:
 * a cancelled generation's result then finds itself no longer the latest.
 */
export function cancelPeaksInProgress(host: ClipPeakSyncHost): void {
  running.get(host)?.clear();
}

/**
 * Regenerate peaks for new clips, changed slices and replaced sources.
 * A clip whose given peaks do (`needsWorker`) is cut from them at once (#1262).
 * A split shortens the left half and gives the right half a new id (#848).
 * Both halves can draw from given peaks while one worker request runs.
 * Replacing or removing a source discards its drawing even when the clip id
 * stays the same (#1003). Repeated syncs for the same part of the same
 * source share the generation already in progress.
 *
 * Called by `<daw-editor>`'s `_drawTracks`: on each structural change the
 * arrangement delivers, on a connect and on a swap; and when its view changes
 * which peaks are wanted (`regeneratePeaks`, the sample rate, a zoom that the
 * peaks there are do not reach).
 */
export function syncPeaksForChangedClips(
  host: ClipPeakSyncHost,
  tracks: readonly ClipTrack[]
): void {
  // Collect all current clip IDs for orphan detection
  const currentClipIds = new Set<string>();
  const jobs = runningOf(host);
  const viewRate = host.effectiveSampleRate;
  const awaited = host._peaksFiles.awaitedAudio(tracks);
  toldNothingToDraw.set(host, warnClipsWithNothingToDraw(tracks, toldNothingToDraw.get(host)));

  for (const track of tracks) {
    for (const clip of track.clips) {
      currentClipIds.add(clip.id);

      // The clip's own source only (as in the React editor): a clip without
      // one draws no waveform, from another clip's buffer or from audio it
      // had before (an updateTrack that took its buffer away, #1003).
      const source = peaksSourceOf(clip);
      if (!source) {
        forgetClip(host, clip.id);
        continue;
      }
      // The part of the source the clip plays, in the source's own samples:
      // peaks need regeneration for a new clip, a changed part, or a source
      // replaced under the same clip id (#1003).
      const inSource = peakSlice(clip, sourceRateOf(source));
      const cached = host._clipOffsets.get(clip.id);
      // A cut fitted to the clip's box: a move can change its width by a pixel.
      const isFitted =
        isMixedRate(source, viewRate) ||
        !Number.isInteger(host._exactSpp) ||
        sampleLineZoom(1, host._exactSpp) !== undefined;
      const sameSource = samePart(cached, inSource);
      const sameBox = cached && samePlace(cached, inSource);
      if (!sameSource || !sameBox) {
        host._clipOffsets = new Map(host._clipOffsets).set(clip.id, inSource);
      }
      const cachedSource = host._clipSources.get(clip.id);
      const sourceChanged = cachedSource !== source;
      const cutChanged = sourceChanged || !sameSource || (isFitted && !sameBox);
      // A trim or zoom can put a cut of the preview in _peaksData while
      // other peaks are still being generated. The new part needs their result.
      const hasPreview = host._peaksFiles.hasPreview(clip.id);
      const needsWorker = host._peakPipeline.needsWorker(source, host.renderSamplesPerPixel);
      const waits = host._peakPipeline.needsGeneration(source, host.renderSamplesPerPixel);
      if (!cutChanged && host._peaksData.has(clip.id) && !hasPreview && !waits) continue;

      // The caches name the clip's source and part now, also when its peaks
      // are being generated already (the clip came back by an undo after a
      // cleanup, or an undo returned to the part in progress).
      if (sourceChanged) {
        host._clipSources = new Map(host._clipSources).set(clip.id, source);
      }
      if (!needsWorker) {
        // Nothing to wait for. A cut that failed was warned; the same source
        // and part would fail again, so only a change tries once more.
        if (!cutChanged) continue;
        host._clipPeaksReady?.(clip.id);
        const peaks = new Map(host._peaksData);
        const cut = cachedCut(host, clip.id, source, inSource);
        if (cut) peaks.set(clip.id, cut);
        else peaks.delete(clip.id);
        host._peaksData = peaks;
        continue;
      }
      // Adoption keeps the loading cut of a file. A trim or split needs the
      // new slice now, including a split's new id, and so does a clip with
      // peaks of its own, or generated ones too coarse for the zoom. The
      // worker continues below.
      const adopting = !cachedSource && hasPreview && !ownPeaksOf(source);
      const recut = cutChanged && !adopting && waits;
      if (recut) {
        const peaks = cachedCut(host, clip.id, source, inSource);
        if (peaks) host._peaksFiles.setPreview(clip.id, peaks, source);
      }
      // Neither another source's peaks (#1003) nor a cut from a previous
      // zoom may hide the current preview.
      if ((sourceChanged || recut) && host._peaksData.has(clip.id)) {
        const peaks = new Map(host._peaksData);
        peaks.delete(clip.id);
        host._peaksData = peaks;
      }
      // After the attempt limit only an available file can supply the waveform.
      if (host._peakPipeline.failedAttempts(source) >= MAX_PEAK_GENERATION_ATTEMPTS) {
        continue;
      }
      // Its peaks file decides whether there is anything to generate.
      const audio = audioOf(source);
      if (audio && awaited.has(audio)) {
        host._peaksFiles.hold(audio);
        continue;
      }
      // Out of the page the next connect's draw starts it.
      if (!host._inPage) continue;
      const inProgress = jobs.get(clip.id);
      if (
        inProgress &&
        inProgress.source === source &&
        samePart(inProgress, inSource) &&
        (!isFitted || samePlace(inProgress, inSource))
      ) {
        continue;
      }

      // Only the latest generation for the current source and part can
      // land, even after a trim away and back. On failure, clear the part
      // unless a preview needs it for zooms. Either way the next sync
      // retries up to the buffer's attempt limit.
      const job: PeaksJob = { source, ...inSource };
      jobs.set(clip.id, job);
      const samplesPerPixel = host.renderSamplesPerPixel;
      const mono = host.mono;
      const isCurrent = () =>
        jobs.get(clip.id) === job &&
        host._clipSources.get(clip.id) === job.source &&
        samePart(host._clipOffsets.get(clip.id), job);
      host._peakPipeline
        .generatePeaks(
          source,
          samplesPerPixel,
          mono,
          inSource.offsetSamples,
          inSource.durationSamples,
          inSource.timeline
        )
        .then(
          (peakData) => {
            if (audio) spreadGenerated(host, audio);
            if (!isCurrent()) return;
            const peaks = atCurrentScale(host, clip.id, job, {
              peaks: peakData,
              samplesPerPixel,
              mono,
            });
            if (peaks === undefined) {
              forgetPart(host, clip.id);
              throw new Error('no data to cut the peaks again at the current zoom');
            }
            // Over before the view hears of it: zoomed in meanwhile, it asks again.
            jobs.delete(clip.id);
            host._peaksData = new Map(host._peaksData).set(clip.id, peaks);
            host._clipPeaksReady?.(clip.id);
          },
          (err: unknown) => {
            // The next sync asks again, up to worklets' limit of attempts for
            // the buffer.
            if (isCurrent()) forgetPart(host, clip.id);
            // Cancelled by the editor (its worker ended at a disconnect): the
            // next sync makes the peaks, and there is nothing to report.
            if (err instanceof Error && err.name === 'AbortError') return;
            // Clips of one buffer share its request, and its failure: warned
            // once per buffer, as React warns once per buffer.
            const audioBuffer = audioOf(source);
            if (audioBuffer && typeof err === 'object' && err !== null) {
              let warned = warnedFailures.get(audioBuffer);
              if (!warned) warnedFailures.set(audioBuffer, (warned = new WeakSet()));
              if (warned.has(err)) return;
              warned.add(err);
            }
            console.warn(
              '[dawcore] ' +
                peakGenerationFailureText(host._peakPipeline.failedAttempts(source), err)
            );
          }
        )
        .catch((err) => {
          console.warn(
            '[dawcore] Failed to generate peaks for clip ' + clip.id + ': ' + String(err)
          );
        })
        .finally(() => {
          if (jobs.get(clip.id) === job) jobs.delete(clip.id);
          host._peaksJobSettled?.();
        });
    }
  }

  // Clean up orphaned entries for clip IDs no longer in any track
  // (e.g., a clip removed, or a whole track undone away)
  cleanupOrphanedClipData(host, currentClipIds);
}

/**
 * Drop what a clip's waveform was drawn from: its source, its part and its
 * peaks. A generation still running for it no longer lands (its source is
 * not the cached one).
 */
function forgetClip(host: ClipPeakSyncHost, clipId: ClipId): void {
  const sources = new Map(host._clipSources);
  sources.delete(clipId);
  host._clipSources = sources;
  const offsets = new Map(host._clipOffsets);
  offsets.delete(clipId);
  host._clipOffsets = offsets;
  const peaks = new Map(host._peaksData);
  peaks.delete(clipId);
  host._peaksData = peaks;
}

/**
 * Remove entries from per-clip Maps for clip IDs that no longer exist in any track.
 * Prevents memory leaks from orphaned AudioBuffer references after split operations.
 */
function cleanupOrphanedClipData(host: ClipPeakSyncHost, currentClipIds: Set<ClipId>): void {
  let sourcesChanged = false;
  let peaksChanged = false;

  for (const id of host._clipSources.keys()) {
    if (!currentClipIds.has(id)) {
      host._clipSources.delete(id);
      sourcesChanged = true;
    }
  }
  let offsetsChanged = false;
  for (const id of host._clipOffsets.keys()) {
    if (!currentClipIds.has(id)) {
      host._clipOffsets.delete(id);
      offsetsChanged = true;
    }
  }
  for (const id of host._peaksData.keys()) {
    if (!currentClipIds.has(id)) {
      host._peaksData.delete(id);
      peaksChanged = true;
    }
  }

  // Reassign Maps that changed — _peaksData is @state() (triggers Lit re-render),
  // _clipSources uses reference identity for change detection in syncPeaksForChangedClips
  if (sourcesChanged) {
    host._clipSources = new Map(host._clipSources);
  }
  if (offsetsChanged) {
    host._clipOffsets = new Map(host._clipOffsets);
  }
  if (peaksChanged) {
    host._peaksData = new Map(host._peaksData);
  }
}
