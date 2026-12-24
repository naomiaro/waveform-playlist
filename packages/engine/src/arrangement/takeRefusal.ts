/**
 * Whether a recorded take may start on a track (#812, #1203): the rule both
 * editors refuse a start with. The track with the take added is core's
 * `withTake`.
 */
import type { TrackId } from '@waveform-playlist/core';
import {
  type ArrangementTrack,
  type LoadingClip,
  isLoadingClip,
  trackKind,
} from '@waveform-playlist/core';
import { isPlaybackRunning } from './attach';
import type { Arrangement } from './types';
import type { ArrangementSourceState } from './sources';

const PREFIX = 'Cannot start recording: ';

/** A take starts at rest: from a stop, or from a pause (maintainer, #1294). */
export function playingRefusal(): Error {
  return new Error(
    `${PREFIX}the playlist is playing. Pause or stop it first. To hear the other tracks ` +
      'during the take, start the take and then the playback.'
  );
}

/** A nameless track is "Untitled" in a developer message (#484), in both editors. */
function label(track: ArrangementTrack): string {
  return '"' + (track.name || 'Untitled') + '"';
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
 * Why a take cannot start on `trackId`, the selected track or `null` for none,
 * or `null` when it can: no track, before the arrangement's first ready, while the playlist plays, a track that is not
 * there, a MIDI track, a track holding a clip whose audio is not loaded. Read
 * from the arrangement as it is now. Both editors refuse a start with it.
 */
export function takeRefusal(arrangement: Arrangement, trackId: TrackId | null): Error | null {
  if (!trackId) {
    return new Error(`${PREFIX}no track selected. Select or create a track first.`);
  }
  // Not before the first ready (#1203): an overdub would play nothing, and a
  // punch-in could not carve clips that have not arrived.
  if (!arrangement.canPlay) {
    return new Error(
      `${PREFIX}the playlist is not ready yet. Start the take once it is ` +
        '(`canPlay`: `useIsPlaying().canPlay`, or `daw-ready` on `<daw-editor>`).'
    );
  }
  if (isPlaybackRunning(arrangement)) return playingRefusal();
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
