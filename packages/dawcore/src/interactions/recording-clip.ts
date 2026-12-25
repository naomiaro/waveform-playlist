/**
 * Recording clip creation extracted from daw-editor to keep the editor under 800 lines.
 * Operates on the editor instance via a narrow interface.
 */

import type { PeakData, ClipId, TrackId } from '@waveform-playlist/core';
import {
  clipSourceSamples,
  createClipFromSeconds,
  recordedClipName,
  withTake,
} from '@waveform-playlist/core';
import { peakGenerationFailureText } from '@waveform-playlist/worklets';
import { announceFailure } from '@waveform-playlist/engine';
import type { Arrangement, RecordingTake } from '@waveform-playlist/engine';
import type { PeakPipeline } from '../workers/peakPipeline';
import type {
  DawClipErrorDetail,
  DawRecordingClipAddDetail,
  DawRecordingErrorDetail,
} from '../events';

export interface RecordingClipHost {
  readonly samplesPerPixel: number;
  /** Render-space samples-per-pixel — tick-derived in beats mode. Finalized
   * peaks MUST be generated at this scale (containers are laid out in render
   * space); the temporal samplesPerPixel draws the wrong width. */
  readonly renderSamplesPerPixel: number;
  readonly mono: boolean;
  readonly isConnected: boolean;
  readonly effectiveSampleRate: number;
  /** The arrangement played now (#848). */
  readonly _arrangement: Arrangement;
  _peaksData: Map<string, PeakData>;
  _clipBuffers: Map<string, AudioBuffer>;
  _clipOffsets: Map<string, { offsetSamples: number; durationSamples: number }>;
  /** Raise the editor zoom floor (recording worker-caches peaks at the
   * pipeline base scale like any other load — the floor must cover them). */
  _raiseZoomFloor(scale: number): void;
  _peakPipeline: PeakPipeline;
  /** A refused edit is rethrown; one the playout adapter threw on stands: `daw-error`, `operation: 'adapter'`. */
  _editPastAdapter(during: string, edit: () => void, arrangement?: Arrangement): void;
  dispatchEvent(event: Event): boolean;
}

/** Resolves once the take is on its track, or was not kept (reported). */
export function addRecordedClip(
  host: RecordingClipHost,
  trackId: TrackId,
  buf: AudioBuffer,
  /** Where the take starts on the timeline, in seconds. */
  start: number,
  /** How much of `buf` is the take, in seconds. */
  duration: number,
  /** Where in `buf` the take starts (the latency to skip), in seconds. */
  offset = 0,
  clipName?: string,
  /** Where the take was started: it is saved there, also when the editor plays
   *  another one since (#1294). */
  arrangement: Arrangement = host._arrangement,
  /** The take it is of, over by now. */
  take?: RecordingTake
): Promise<void> {
  // The part of the buffer the take is, in the buffer's own samples.
  const { offsetSamples, durationSamples: durSamples } = clipSourceSamples(
    { start, offset, duration },
    buf.sampleRate
  );
  // Slice off latency samples so peaks and playback only cover the audible portion
  let trimmedBuf = buf;
  if (offsetSamples > 0 && offsetSamples < buf.length) {
    const trimmed = new AudioBuffer({
      numberOfChannels: buf.numberOfChannels,
      length: durSamples,
      sampleRate: buf.sampleRate,
    });
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const source = buf.getChannelData(ch);
      trimmed.copyToChannel(source.subarray(offsetSamples, offsetSamples + durSamples), ch);
    }
    trimmedBuf = trimmed;
  }

  const clip = createClipFromSeconds({
    audioBuffer: trimmedBuf,
    start,
    duration: durSamples / buf.sampleRate,
    offset: 0, // offset already applied by slicing
    gain: 1,
    name: recordedClipName(clipName),
  });
  host._clipBuffers = new Map(host._clipBuffers).set(clip.id, trimmedBuf);
  // Record the offsets like every other clip-insertion path — without this
  // entry the peak sync of the next structural change treats the clip as
  // uncached and re-runs the worker after EVERY recording.
  host._clipOffsets.set(clip.id, { offsetSamples: 0, durationSamples: durSamples });
  /** Puts the take in, with its peaks, or with none yet (the next sync makes them). */
  const enterTake = (pd: PeakData | null): void => {
    // The editor caches what it draws: a swap back makes the peaks.
    const isPlayed = host._arrangement === arrangement;
    if (!isPlayed) forgetClip(host, clip.id);
    if (!arrangement.getTracks().some((t) => t.id === trackId)) {
      // Track was removed during peak generation — clean up the orphaned
      // buffer and never insert the peaks entry (this clip never reaches
      // the engine, so nothing else would ever delete it).
      const next = new Map(host._clipBuffers);
      next.delete(clip.id);
      host._clipBuffers = next;
      host._clipOffsets.delete(clip.id);
      return;
    }
    if (pd && isPlayed) host._peaksData = new Map(host._peaksData).set(clip.id, pd);
    // One undo step, from the track as it is now so its loading clips
    // stay. Punch-in replace (#579): the recorded clip owns [start,
    // start + duration) — carve overlapped content out before
    // inserting (parity with the React provider), a clip still loading in
    // seconds (#859: clips do not overlap, and the arrangement refuses an
    // edit that adds an overlap). A loading tail the carve dropped (less than
    // a grid unit of its peaks left) is reported with the change (#1067).
    // The tail of a split clip gets an id no clip of the arrangement holds
    // (#1119). Core's `withTake`, which React's recording hook calls too.
    // A track removed meanwhile changes nothing, as before.
    try {
      const tracks = arrangement.getTracks();
      const current = tracks.find((t) => t.id === trackId);
      if (current) {
        const { track, removedClips } = withTake(current, clip, tracks);
        // A take the playout adapter threw on is saved (#1118): reported,
        // and the rest goes on. Only a refusal reaches the catch.
        host._editPastAdapter(
          'a take was saved on track "' + trackId + '"',
          () => arrangement.updateTrack(trackId, track, { removedClips }),
          arrangement
        );
        // The arrangement lists them as requested; the take reports them
        // itself, with what happened (#1067, maintainer's ruling 5).
        if (host.isConnected) {
          for (const clipId of removedClips) {
            host.dispatchEvent(
              new CustomEvent<DawClipErrorDetail>('daw-clip-error', {
                bubbles: true,
                composed: true,
                detail: { trackId, clipId, error: droppedByTake(clipId) },
              })
            );
          }
        }
      }
    } catch (refusal) {
      // The arrangement refused the track with the take (its kind changed
      // during the take, say): the take is lost, and said so as a recording
      // error, not as a peaks failure.
      forgetClip(host, clip.id);
      const cause = refusal instanceof Error ? refusal : new Error(String(refusal));
      const error = Object.assign(
        new Error(
          'Recording completed but the take could not be saved on track "' +
            trackId +
            '": ' +
            cause.message
        ),
        { cause }
      );
      console.warn('[dawcore] ' + error.message);
      // By the editor, which can play another arrangement by now.
      announceFailure(host._arrangement, { what: 'recording', error, take });
      if (host.isConnected) {
        host.dispatchEvent(
          new CustomEvent<DawRecordingErrorDetail>('daw-recording-error', {
            bubbles: true,
            composed: true,
            detail: { trackId, error },
          })
        );
      }
      return;
    }
    // Once the take is in (a refused take raises nothing). The same floor policy as every loaded clip (_clipPeaksReady): the worker cached this
    // buffer's WaveformData at the base scale — zooming finer than it
    // would render the recorded waveform squeezed in its container.
    if (isPlayed) host._raiseZoomFloor(host._peakPipeline.getCachedScale(trimmedBuf));
    // daw-recording-complete fires BEFORE the clip exists (it is
    // cancelable), so it cannot carry the id. This follow-up fires once
    // the clip is on its track (#659).
    if (host.isConnected) {
      host.dispatchEvent(
        new CustomEvent<DawRecordingClipAddDetail>('daw-recording-clip-add', {
          bubbles: true,
          composed: true,
          detail: { trackId, clipId: clip.id },
        })
      );
    }
  };
  // Out of the page the editor draws nothing new, and a worker it started would
  // not be ended: the peaks are made once it is back.
  if (!host.isConnected) {
    enterTake(null);
    return Promise.resolve();
  }
  return host._peakPipeline
    .generatePeaks(trimmedBuf, host.renderSamplesPerPixel, host.mono)
    .then(enterTake, (err: unknown) => {
      // The take is kept without its peaks, as any clip whose peaks fail is
      // (#683; React keeps a take the same way): the next sync asks again, up
      // to worklets' limit. Cancelled by the editor's own disconnect, it is not
      // warned (a track's load is kept too, #917).
      if (!(err instanceof Error && err.name === 'AbortError')) {
        console.warn(
          '[dawcore] ' +
            peakGenerationFailureText(host._peakPipeline.failedAttempts(trimmedBuf), err)
        );
      }
      enterTake(null);
    });
}

/**
 * The error of a loading clip's tail a take dropped (#1067): after the
 * punch-in, less than a grid unit of its peaks was left after its offset.
 */
function droppedByTake(clipId: ClipId): Error {
  return new Error(
    'clip "' +
      clipId +
      '": a recording covered the rest of this clip\'s audio (its peaks end where the take ends); ' +
      'the part after the take is removed'
  );
}

/** Drop the caches a recorded clip that never entered the arrangement left. */
function forgetClip(host: RecordingClipHost, clipId: ClipId): void {
  const next = new Map(host._clipBuffers);
  next.delete(clipId);
  host._clipBuffers = next;
  host._clipOffsets.delete(clipId);
  if (host._peaksData.has(clipId)) {
    const peaks = new Map(host._peaksData);
    peaks.delete(clipId);
    host._peaksData = peaks;
  }
}
