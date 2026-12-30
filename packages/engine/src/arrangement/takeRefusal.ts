/**
 * What both editors say of a take and its track: whether it may start there
 * (#812, #1203), that the track stays while it is there, and that it could not
 * be saved. The track with the take added is core's `withTake`.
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
function label(track: Pick<ArrangementTrack, 'name'>): string {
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

/** What is asked for that would take a track's id out of the arrangement. */
export type TrackLoss = 'removal' | 'new id';

/** Why a take keeps its track from this, or `null`. The public form is `trackRemovalRefusal`. */
export function trackLossRefusal(
  arrangement: Pick<Arrangement, 'getTracks' | 'takeTrackIds'>,
  trackId: TrackId,
  loss: TrackLoss
): Error | null {
  if (!arrangement.takeTrackIds.has(trackId)) return null;
  const track = arrangement.getTracks().find((t) => t.id === trackId);
  if (!track) return null;
  const what =
    loss === 'removal'
      ? `Cannot remove track ${label(track)}: `
      : `Cannot give track ${label(track)} another id: `;
  return new Error(
    `${what}a take is being recorded onto it, or saved. Stop the take first, and wait for its end.`
  );
}

/**
 * Why a track cannot be taken out, or `null` when it can: a take is on it, from
 * its start until its clip is in (maintainer, 2026-12-24). The arrangement
 * throws it; an editor that has something of its own to let go of asks first. A
 * track an Undo took out is refused nothing.
 */
export function trackRemovalRefusal(
  arrangement: Pick<Arrangement, 'getTracks' | 'takeTrackIds'>,
  trackId: TrackId
): Error | null {
  return trackLossRefusal(arrangement, trackId, 'removal');
}

/**
 * The error of a take whose audio is on no track: the track is gone (an Undo
 * took it), or the arrangement refused the track with the take, which `refusal`
 * then is and the error keeps as its `cause`. A screen reader is read the
 * message: it names the track, never an id.
 */
export function takeNotSaved(trackName: string, refusal?: unknown): Error {
  const what = `The recording on ${label({ name: trackName })} could not be saved: `;
  if (refusal === undefined) return new Error(`${what}the track is gone.`);
  const cause = refusal instanceof Error ? refusal : new Error(String(refusal));
  return Object.assign(new Error(`${what}the track does not take it.`), { cause });
}
