/**
 * A clip element the page moves into another `<daw-track>` of the same
 * editor (#848, the maintainer's choice a). Like a `<track>` moved to another
 * `<video>`, its clip leaves the old track and enters the new one, as it is
 * (its times, its audio), in one undo step. On `dev` the new track took the
 * clip and the old one kept it.
 */
import { assertClipsOfTrackKind, callPastAdapter } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';
import { isLoadingClip, isMidiClip } from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  ClipId,
  LoadingClip,
  TrackClip,
  TrackId,
  TrackKind,
} from '@waveform-playlist/core';
import { clipKindError, clipOverlapError } from './track-entry';

/**
 * One `updateTrack` past a playout adapter that throws (engine's
 * `callPastAdapter`). A throw that changed nothing is the arrangement refusing
 * the update: it is rethrown. A throw after the change was made is an
 * adapter's: the update stands (the editor hears of its own adapter from the
 * engine's `adaptererror`), so a move or a take-over can finish and no clip is
 * left on neither track.
 */
export function updateTrackPastAdapter(
  arrangement: Arrangement,
  trackId: TrackId,
  next: Parameters<Arrangement['updateTrack']>[1]
): void {
  callPastAdapter(arrangement, () => arrangement.updateTrack(trackId, next));
}

/** The track of an arrangement that holds a clip, other than `exceptTrackId`. */
export function trackHoldingClip(
  arrangement: Arrangement,
  clipId: ClipId,
  exceptTrackId: TrackId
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
 * that throws does not stop the move (`updateTrackPastAdapter`).
 */
export function moveClipToTrack(
  arrangement: Arrangement,
  fromTrackId: TrackId,
  toTrackId: TrackId,
  clipId: ClipId,
  toKind: TrackKind
): Error | null {
  const tracks = arrangement.getTracks();
  const clip = tracks.find((t) => t.id === fromTrackId)?.clips.find((c) => c.id === clipId);
  const to = tracks.find((t) => t.id === toTrackId);
  if (!clip || !to) return new Error('clip "' + clipId + '" or track "' + toTrackId + '" is gone');
  const kindError = clipKindError(
    to.name || 'Untitled',
    toKind,
    isMidiClip(clip),
    clip.name || clipId
  );
  if (kindError) return kindError;
  // The clip leaves its track before it enters the other (a clip id is on one
  // track only, #1034), so what could refuse the entry is checked here, with
  // the engine's own rules, before anything changes: a refusal must change
  // nothing, also inside the app's transaction (a put-back would leave it a
  // step). The kind is the track's, which the caller's `toKind` may not be.
  try {
    assertClipsOfTrackKind({ ...to, clips: [...to.clips, clip] });
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
  const overlap = clipOverlapError(to.name || 'Untitled', to.clips, clip, clip.name || clipId);
  if (overlap) return overlap;
  // Joined, not replaced, when the app has a transaction open.
  const own = arrangement.inTransaction !== true;
  if (own) arrangement.beginTransaction();
  // The move goes on past an adapter's throw, so the clip always ends up on
  // one of the two tracks (review of #995).
  const update = (trackId: TrackId, next: Parameters<Arrangement['updateTrack']>[1]) =>
    updateTrackPastAdapter(arrangement, trackId, next);
  try {
    // The remove first: the arrangement refuses a clip id that another track
    // holds (#1034), so the clip is never on two tracks, not for a moment.
    update(fromTrackId, (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== clipId) }));
    update(toTrackId, (t) => ({ ...t, clips: [...t.clips, clip] }));
  } catch (err) {
    // The put-back goes past a throwing adapter too (#1224): the refusal is
    // still what is returned.
    if (own) callPastAdapter(arrangement, () => arrangement.abortTransaction());
    return err instanceof Error ? err : new Error(String(err));
  }
  if (own) arrangement.commitTransaction();
  return null;
}

/**
 * The clips of a track that has just entered without the clips it takes over
 * (`movedIds`), with those among them, in the order the page declared them.
 *
 * An earlier clip whose file was loaded already got its length at the entry,
 * with the moved clip not there to cut it. One that reaches a moved clip goes
 * back in as it was declared, still to be loaded: the arrangement gives it its
 * length again and cuts it where the moved clip starts, as it does when the
 * file arrives later. (One that declares a length reaching the moved clip
 * never gets here: that clip was refused.) A clip the track no longer holds,
 * one with nothing of its audio left, is not put back.
 */
export function withMovedClips(
  declared: ArrangementTrack,
  movedIds: ReadonlySet<ClipId>,
  held: readonly (TrackClip | LoadingClip)[]
): (TrackClip | LoadingClip)[] {
  const movedClips = declared.clips.filter((c) => movedIds.has(c.id));
  return declared.clips.flatMap((clip) => {
    if (movedIds.has(clip.id)) return [clip];
    const now = held.find((c) => c.id === clip.id);
    if (!now) return [];
    const reachesMoved =
      isLoadingClip(clip) &&
      clipOverlapError(declared.name || 'Untitled', movedClips, now, now.name || now.id) !== null;
    return [reachesMoved ? clip : now];
  });
}
