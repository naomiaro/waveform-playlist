/**
 * A `<daw-clip>` the page moves into another `<daw-track>` of the same
 * editor (#848, the maintainer's choice a). Like a `<track>` moved to another
 * `<video>`, its clip leaves the old track and enters the new one, as it is
 * (its times, its audio), in one undo step. On `dev` the new track took the
 * clip and the old one kept it.
 */
import {
  assertClipsOfTrackKind,
  assertNoOverlappingClips,
  callPastAdapter,
} from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';
import type { TrackKind } from '@waveform-playlist/core';
import { clipKindError } from './track-entry';

/**
 * One `updateTrack` past a playout adapter that throws (engine's
 * `callPastAdapter`). A throw that changed nothing is the arrangement refusing
 * the update: it is rethrown. A throw after the change was made is a
 * listener's: the update stands and the error goes to `onAdapterError`, so a
 * move or a take-over can finish and no clip is left on neither track.
 */
export function updateTrackPastAdapter(
  arrangement: Arrangement,
  trackId: string,
  next: Parameters<Arrangement['updateTrack']>[1],
  onAdapterError: (error: unknown) => void
): void {
  const failure = callPastAdapter(arrangement, () => arrangement.updateTrack(trackId, next));
  if (failure) onAdapterError(failure.error);
}

/** The track of an arrangement that holds a clip, other than `exceptTrackId`. */
export function trackHoldingClip(
  arrangement: Arrangement,
  clipId: string,
  exceptTrackId: string
): string | null {
  const track = arrangement
    .getTracks()
    .find((t) => t.id !== exceptTrackId && t.clips.some((c) => c.id === clipId));
  return track?.id ?? null;
}

/**
 * Move a clip from one track to another: one undo step (a transaction, or
 * part of the app's when one is open: review of #995). Returns the error that
 * refused it (a clip of the other kind, or one that would overlap a clip of
 * the track it moves to: #859) and changes nothing then. A playout adapter
 * that throws after the move was made does not stop it: its first error goes
 * to `onAdapterError` once the move is done (the editor reports any other from
 * the engine's `adaptererror`).
 */
export function moveClipToTrack(
  arrangement: Arrangement,
  fromTrackId: string,
  toTrackId: string,
  clipId: string,
  toKind: TrackKind,
  onAdapterError: (error: unknown) => void = (error) =>
    console.error('[dawcore] The playout adapter failed while a clip moved:', error)
): Error | null {
  const tracks = arrangement.getTracks();
  const clip = tracks.find((t) => t.id === fromTrackId)?.clips.find((c) => c.id === clipId);
  const to = tracks.find((t) => t.id === toTrackId);
  if (!clip || !to) return new Error('clip "' + clipId + '" or track "' + toTrackId + '" is gone');
  const isMidi = 'midiNotes' in clip && clip.midiNotes != null;
  const kindError = clipKindError(to.name || 'Untitled', toKind, isMidi, clip.name || clipId);
  if (kindError) return kindError;
  // The clip leaves its track before it enters the other (a clip id is on one
  // track only, #1034), so what could refuse the entry is checked here, with
  // the engine's own checks, before anything changes: a refusal must change
  // nothing, also inside the app's transaction (a put-back would leave it a
  // step). The kind is the track's, which the caller's `toKind` may not be.
  try {
    const entered = { ...to, clips: [...to.clips, clip] };
    assertClipsOfTrackKind(entered);
    assertNoOverlappingClips(entered);
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
  // Joined, not replaced, when the app has a transaction open.
  const own = arrangement.inTransaction !== true;
  if (own) arrangement.beginTransaction();
  const adapterErrors: unknown[] = [];
  // The move goes on past an adapter's throw, so the clip always ends up on
  // one of the two tracks (review of #995).
  const update = (trackId: string, next: Parameters<Arrangement['updateTrack']>[1]) =>
    updateTrackPastAdapter(arrangement, trackId, next, (error) => adapterErrors.push(error));
  try {
    // The remove first: the arrangement refuses a clip id that another track
    // holds (#1034), so the clip is never on two tracks, not for a moment.
    update(fromTrackId, (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== clipId) }));
    update(toTrackId, (t) => ({ ...t, clips: [...t.clips, clip] }));
  } catch (err) {
    // The put-back goes past a throwing adapter too (#1224): the refusal is
    // still what is returned, and the adapter's error is passed on.
    if (own) {
      const failure = callPastAdapter(arrangement, () => arrangement.abortTransaction());
      if (failure) adapterErrors.push(failure.error);
    }
    if (adapterErrors.length > 0) onAdapterError(adapterErrors[0]);
    return err instanceof Error ? err : new Error(String(err));
  }
  if (own) arrangement.commitTransaction();
  if (adapterErrors.length > 0) onAdapterError(adapterErrors[0]);
  return null;
}
