/**
 * The track a take is recorded onto, in the arrangement that owns it (#812):
 * whether a take may start there, and the track with the take added.
 */
import {
  type ArrangementTrack,
  type AudioClip,
  type LoadingClip,
  carveTrackClipRange,
  isLoadingClip,
  trackKind,
} from '@waveform-playlist/core';
import type { Arrangement, ArrangementSourceState } from '@waveform-playlist/engine';

const PREFIX = 'Cannot start recording: ';

function label(track: ArrangementTrack): string {
  return '"' + (track.name || track.id) + '"';
}

/**
 * True when the source shows as failed because a clip of it could not be
 * made from its audio, not because its load failed. The arrangement names
 * such a failure `clip "<id>": <reason>`, after the first clip of the
 * current tracks it could not make from that source.
 */
function isUnusableClipFailure(
  arrangement: Arrangement,
  clip: LoadingClip,
  state: ArrangementSourceState
): boolean {
  const message = state.error?.message ?? '';
  return arrangement
    .getTracks()
    .some((t) =>
      t.clips.some(
        (c) => isLoadingClip(c) && c.src === clip.src && message.startsWith(`clip "${c.id}": `)
      )
    );
}

/** Why a take cannot be recorded over a clip whose audio is not loaded. */
function loadingClipRefusal(
  arrangement: Arrangement,
  track: ArrangementTrack,
  clip: LoadingClip
): Error {
  const state = arrangement.sources.getSnapshot().sources.get(clip.src);
  if (state?.status !== 'failed') {
    return new Error(
      `${PREFIX}${label(track)} holds a clip whose audio is still loading ("${clip.id}"). ` +
        'Start the take once it has loaded.'
    );
  }
  const reason = state.error?.message ?? 'unknown error';
  if (isUnusableClipFailure(arrangement, clip, state)) {
    return new Error(
      `${PREFIX}a clip on ${label(track)} cannot be made from its audio (${reason}). ` +
        'Correct or remove the clip.'
    );
  }
  return new Error(
    `${PREFIX}the audio of clip "${clip.id}" on ${label(track)} could not be loaded ` +
      `(${reason}). Retry it with arrangement.retry(), or remove the clip.`
  );
}

/**
 * Why a take cannot start on `trackId`, or `null` when it can. Read from the
 * arrangement's tracks as they are now.
 */
export function takeRefusal(arrangement: Arrangement, trackId: string): Error | null {
  const target = arrangement.getTracks().find((t) => t.id === trackId);
  if (!target) {
    return new Error(
      `${PREFIX}the selected track "${trackId}" is not in the arrangement. ` +
        'Add it with arrangement.addTrack() first.'
    );
  }
  // A track holds one kind of clip (#756): a take is audio.
  if (trackKind(target) === 'midi') {
    return new Error(
      `${PREFIX}${label(target)} is a MIDI track. Select or create an audio track first.`
    );
  }
  // A take does not start on a track that holds a clip still loading (or one
  // that failed). A punch-in carves the clips it overlaps; a loading clip an
  // Undo brings back during the take is carved in seconds (#859).
  const loading = target.clips.find(isLoadingClip);
  return loading ? loadingClipRefusal(arrangement, target, loading) : null;
}

/**
 * The error for a take the arrangement refused at the end (its track's kind
 * changed during the take, or the track with the take still has clips that
 * overlap: #859): says the recorded audio is lost, and keeps the
 * arrangement's error as `cause`.
 */
export function takeNotSaved(trackId: string, refusal: unknown): Error {
  const cause = refusal instanceof Error ? refusal : new Error(String(refusal));
  return Object.assign(
    new Error(
      `Recording completed but the take could not be saved on track "${trackId}": ` + cause.message
    ),
    { cause }
  );
}

/** The track with a take added, and the clips the carve dropped. */
export interface TrackWithTake {
  track: ArrangementTrack;
  /** For `arrangement.updateTrack(…, { removedClips })`: reported as removed. */
  removedClips: string[];
}

/**
 * The track with the take added: the take owns [start, start + duration) and
 * the clips it overlaps are trimmed, removed or split (#579). A clip that is
 * still loading (one an undo brought back during the take) is carved in
 * seconds (#859: clips do not overlap, and the arrangement refuses a track
 * whose clips do). A loading tail the carve dropped (less than a grid unit
 * of its peaks left, #1067) is listed in `removedClips`. The tail of a clip
 * the take splits gets an id that neither the take nor a clip of `tracks`
 * (the arrangement's) holds (#1119).
 */
export function withTake(
  track: ArrangementTrack,
  take: AudioClip,
  tracks: readonly ArrangementTrack[]
): TrackWithTake {
  const takenIds = [take.id, ...tracks.flatMap((t) => t.clips.map((clip) => clip.id))];
  const carved = carveTrackClipRange(track.clips, take.start, take.start + take.duration, {
    takenIds,
  });
  return {
    track: { ...track, clips: [...carved.clips, take] },
    removedClips: carved.dropped.map((clip) => clip.id),
  };
}
