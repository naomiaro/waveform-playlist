import { clipSourceSamples } from '@waveform-playlist/core';
import {
  MAX_PEAK_GENERATION_ATTEMPTS,
  peakGenerationFailureText,
} from '@waveform-playlist/worklets';
import type { ClipTrack, PeakData } from '@waveform-playlist/core';
import type { PeakPipeline } from '../workers/peakPipeline';

/** Host interface for clip peak synchronization. */
export interface ClipPeakSyncHost {
  /** The effective samplesPerPixel for rendering (tick-derived in beats mode). */
  readonly renderSamplesPerPixel: number;
  readonly mono: boolean;
  _clipBuffers: Map<string, AudioBuffer>;
  _clipOffsets: Map<string, { offsetSamples: number; durationSamples: number }>;
  _peaksData: Map<string, PeakData>;
  _peakPipeline: PeakPipeline;
  /** Told when a clip's peaks are made (the zoom floor, a preview to drop). */
  _clipPeaksReady?(clipId: string, audioBuffer: AudioBuffer): void;
}

/** A generation of a clip's peaks that has not settled: its buffer and the part of it. */
interface PeaksJob {
  readonly buffer: AudioBuffer;
  readonly offsetSamples: number;
  readonly durationSamples: number;
}

/**
 * Failures already warned, per audio buffer: the clips of one buffer all
 * receive its request's failure, and a worker that fails rejects the requests
 * of every buffer it holds with one reason, which is warned once per buffer.
 */
const warnedFailures = new WeakMap<AudioBuffer, WeakSet<object>>();

/** The generations in progress, by host and clip id. */
const running = new WeakMap<ClipPeakSyncHost, Map<string, PeaksJob>>();

/**
 * The peaks of a generation, at the current scale. When the zoom (or mono)
 * changed while they were being made, the re-extraction the change made could
 * not reach a buffer whose data was not made yet, so they are cut again from
 * that data, now cached. So are peaks cut with other channels than the clip is
 * drawn with now: a `.dat` that arrived after the audio counted meanwhile, and
 * its re-cut came before them. Undefined when there is nothing to cut them
 * from: the real pipeline caches the data before the generation resolves, so
 * only a pipeline that keeps no data gives it, and the caller treats it as a
 * failure.
 */
function atCurrentScale(
  host: ClipPeakSyncHost,
  clipId: string,
  job: PeaksJob,
  generated: { peaks: PeakData; samplesPerPixel: number; mono: boolean }
): PeakData | undefined {
  if (
    host.renderSamplesPerPixel === generated.samplesPerPixel &&
    host.mono === generated.mono &&
    generated.peaks.data.length === host._peakPipeline.drawnChannels(job.buffer, host.mono)
  ) {
    return generated.peaks;
  }
  return host._peakPipeline
    .reextractPeaks(
      new Map([[clipId, job.buffer]]),
      host.renderSamplesPerPixel,
      host.mono,
      new Map([[clipId, job]])
    )
    .get(clipId);
}

/** Forgets a clip's part, so the next sync makes its peaks again. */
function forgetPart(host: ClipPeakSyncHost, clipId: string): void {
  const offsets = new Map(host._clipOffsets);
  offsets.delete(clipId);
  host._clipOffsets = offsets;
}

/** Whether two parts of a buffer are the same, in the buffer's samples. */
function samePart(
  a: { offsetSamples: number; durationSamples: number } | undefined,
  b: { offsetSamples: number; durationSamples: number }
): boolean {
  return (
    a !== undefined &&
    a.offsetSamples === b.offsetSamples &&
    a.durationSamples === b.durationSamples
  );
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
 * Regenerate peaks for clips that are new, whose offset/duration changed, or
 * whose buffer was replaced under the same id (#1003): such a clip draws no
 * peaks until the new buffer's land, and none when they fail. Handles split (the
 * left half keeps its id with a shorter duration, the right half is a new id;
 * #848) and trim (same ID, changed bounds). A clip without audio (one whose
 * buffer an `updateTrack` took away) has its buffer, part and peaks dropped:
 * it draws no waveform. A clip
 * whose peaks are being made for the same part of the same buffer is not
 * sent again: two syncs before the first result (a swap or a connect, then
 * the engine's attach) make its peaks once.
 *
 * Called by `<daw-editor>`'s `_drawTracks`: on each structural change the
 * arrangement delivers, on a connect and on a swap.
 */
export function syncPeaksForChangedClips(
  host: ClipPeakSyncHost,
  tracks: readonly ClipTrack[]
): void {
  // Collect all current clip IDs for orphan detection
  const currentClipIds = new Set<string>();
  const jobs = runningOf(host);

  for (const track of tracks) {
    for (const clip of track.clips) {
      currentClipIds.add(clip.id);

      const cached = host._clipOffsets.get(clip.id);
      const hasPeaks = host._peaksData.has(clip.id) && cached !== undefined;
      // The clip's own audio only (as in the React editor): a clip without
      // audio draws no waveform, from another clip's buffer or from audio it
      // had before (an updateTrack that took its buffer away, #1003).
      const audioBuffer = clip.audioBuffer;
      if (!audioBuffer) {
        forgetClip(host, clip.id);
        console.warn(
          '[dawcore] syncPeaksForChangedClips: no AudioBuffer for clip ' +
            clip.id +
            ' — waveform will be blank'
        );
        continue;
      }
      // The part of the buffer the clip plays, in the buffer's own samples:
      // peaks need regeneration for a new clip, a changed part, or a buffer
      // replaced under the same clip id (#1003).
      const inSource = clipSourceSamples(clip, audioBuffer.sampleRate);
      if (
        hasPeaks &&
        host._clipBuffers.get(clip.id) === audioBuffer &&
        cached.offsetSamples === inSource.offsetSamples &&
        cached.durationSamples === inSource.durationSamples
      ) {
        continue;
      }

      // The caches name the clip's buffer and part now, also when its peaks
      // are being made already (the clip came back by an undo after a
      // cleanup, or an undo returned to the part being made).
      const cachedBuffer = host._clipBuffers.get(clip.id);
      if (cachedBuffer !== audioBuffer) {
        host._clipBuffers = new Map(host._clipBuffers).set(clip.id, audioBuffer);
        // Peaks are only ever stored with the buffer they were made from, so
        // peaks held now are another buffer's (one replaced under the same
        // id): the clip draws nothing until its own peaks land, and nothing
        // when they fail or are not asked for, as in the React editor, which
        // looks peaks up by buffer (#1003).
        if (host._peaksData.has(clip.id)) {
          const peaks = new Map(host._peaksData);
          peaks.delete(clip.id);
          host._peaksData = peaks;
        }
      }
      if (!samePart(host._clipOffsets.get(clip.id), inSource)) {
        host._clipOffsets = new Map(host._clipOffsets).set(clip.id, inSource);
      }
      // A buffer whose peaks failed too often is not asked for again: its
      // clips draw no waveform, and the last failure's warning said so.
      if (host._peakPipeline.failedAttempts(audioBuffer) >= MAX_PEAK_GENERATION_ATTEMPTS) {
        continue;
      }
      const inProgress = jobs.get(clip.id);
      if (inProgress && inProgress.buffer === audioBuffer && samePart(inProgress, inSource)) {
        continue;
      }

      // Generate peaks asynchronously. A result lands, and a failure clears
      // the part (so the next sync tries again), only while the generation is
      // the clip's latest and the caches still name its buffer and part. A
      // generation replaced by a later one is dropped, also one for the same
      // part (a trim away and back: the later one may be at another zoom),
      // and so is one for a part replaced since (a trim, updateClip), for
      // another buffer, or for a clip gone (a removal, a swap).
      const job: PeaksJob = { buffer: audioBuffer, ...inSource };
      jobs.set(clip.id, job);
      const samplesPerPixel = host.renderSamplesPerPixel;
      const mono = host.mono;
      const isCurrent = () =>
        jobs.get(clip.id) === job &&
        host._clipBuffers.get(clip.id) === job.buffer &&
        samePart(host._clipOffsets.get(clip.id), job);
      host._peakPipeline
        .generatePeaks(
          audioBuffer,
          samplesPerPixel,
          mono,
          inSource.offsetSamples,
          inSource.durationSamples
        )
        .then(
          (peakData) => {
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
            host._peaksData = new Map(host._peaksData).set(clip.id, peaks);
            host._clipPeaksReady?.(clip.id, audioBuffer);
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
            if (typeof err === 'object' && err !== null) {
              let warned = warnedFailures.get(audioBuffer);
              if (!warned) warnedFailures.set(audioBuffer, (warned = new WeakSet()));
              if (warned.has(err)) return;
              warned.add(err);
            }
            console.warn(
              '[dawcore] ' +
                peakGenerationFailureText(host._peakPipeline.failedAttempts(audioBuffer), err)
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
        });
    }
  }

  // Clean up orphaned entries for clip IDs no longer in any track
  // (e.g., a clip removed, or a whole track undone away)
  cleanupOrphanedClipData(host, currentClipIds);
}

/**
 * Drop what a clip's waveform was drawn from: its buffer, its part and its
 * peaks. A generation still running for it no longer lands (its buffer is
 * not the cached one).
 */
function forgetClip(host: ClipPeakSyncHost, clipId: string): void {
  const buffers = new Map(host._clipBuffers);
  buffers.delete(clipId);
  host._clipBuffers = buffers;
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
function cleanupOrphanedClipData(host: ClipPeakSyncHost, currentClipIds: Set<string>): void {
  let buffersChanged = false;
  let peaksChanged = false;

  for (const id of host._clipBuffers.keys()) {
    if (!currentClipIds.has(id)) {
      host._clipBuffers.delete(id);
      buffersChanged = true;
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
  // _clipBuffers uses reference identity for change detection in syncPeaksForChangedClips
  if (buffersChanged) {
    host._clipBuffers = new Map(host._clipBuffers);
  }
  if (offsetsChanged) {
    host._clipOffsets = new Map(host._clipOffsets);
  }
  if (peaksChanged) {
    host._peaksData = new Map(host._peaksData);
  }
}
