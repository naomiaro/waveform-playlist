/**
 * A `<daw-clip>` the page moves into another `<daw-track>` of the same
 * editor (#848, the maintainer's choice a). Like a `<track>` moved to another
 * `<video>`, its clip leaves the old track and enters the new one, as it is
 * (its times, its audio), in one undo step. On `dev` the new track took the
 * clip and the old one kept it.
 */
import type { Arrangement } from '@waveform-playlist/engine';
import type { TrackKind } from '@waveform-playlist/core';
import { clipKindError } from './track-entry';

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
 * the track it moves to: #859) and changes nothing then.
 */
export function moveClipToTrack(
  arrangement: Arrangement,
  fromTrackId: string,
  toTrackId: string,
  clipId: string,
  toKind: TrackKind
): Error | null {
  const tracks = arrangement.getTracks();
  const clip = tracks.find((t) => t.id === fromTrackId)?.clips.find((c) => c.id === clipId);
  const to = tracks.find((t) => t.id === toTrackId);
  if (!clip || !to) return new Error('clip "' + clipId + '" or track "' + toTrackId + '" is gone');
  const isMidi = 'midiNotes' in clip && clip.midiNotes != null;
  const kindError = clipKindError(to.name || 'Untitled', toKind, isMidi, clip.name || clipId);
  if (kindError) return kindError;
  // Joined, not replaced, when the app has a transaction open.
  const own = arrangement.inTransaction !== true;
  if (own) arrangement.beginTransaction();
  let adapterError: unknown = null;
  // One update: a throw that changed nothing is a refusal (rethrown); one
  // after the change was made is the playout adapter's (the arrangement
  // throws a listener's error to the caller once delivered), and the move
  // goes on, so the clip is never left on both tracks (review of #995).
  const update = (trackId: string, next: Parameters<Arrangement['updateTrack']>[1]) => {
    const before = arrangement.getTracks().find((t) => t.id === trackId);
    try {
      arrangement.updateTrack(trackId, next);
    } catch (err) {
      if (arrangement.getTracks().find((t) => t.id === trackId) === before) throw err;
      adapterError ??= err;
    }
  };
  try {
    // The add first: it is the one that can be refused (an overlap), and then
    // nothing has changed, also inside the app's transaction, which must not
    // be aborted. A clip id on two tracks for a moment is allowed.
    update(toTrackId, (t) => ({ ...t, clips: [...t.clips, clip] }));
    update(fromTrackId, (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== clipId) }));
  } catch (err) {
    if (own) arrangement.abortTransaction();
    return err instanceof Error ? err : new Error(String(err));
  }
  if (own) arrangement.commitTransaction();
  if (adapterError) {
    console.error('[dawcore] The playout adapter failed while a clip moved:', adapterError);
  }
  return null;
}
