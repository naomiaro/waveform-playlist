/**
 * A clip element the page moves into another `<daw-track>` of the same
 * editor (#848, the maintainer's choice a). Like a `<track>` moved to another
 * `<video>`, its clip leaves the old track and enters the new one, as it is
 * (its times, its audio), in one undo step. On `dev` the new track took the
 * clip and the old one kept it.
 */
import { assertClipsOfTrackKind, callPastAdapter } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';
import { clipKind, trackKind } from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  NewTrack,
  ClipId,
  LoadingClip,
  TrackClip,
  TrackId,
  TrackKind,
} from '@waveform-playlist/core';
import type { RefusedClip } from '../types';
import { clipKindError, clipOverlapError } from './track-entry';

type AnyClip = TrackClip | LoadingClip;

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
    clipKind(clip) === 'midi',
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
    return asError(err);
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
    assertHeld(arrangement, toTrackId);
    update(toTrackId, (t) => ({ ...t, clips: [...t.clips, clip] }));
  } catch (err) {
    return takeBack(arrangement, own, [{ clip, home: fromTrackId }], err)[0].error;
  }
  if (own) arrangement.commitTransaction();
  return null;
}

/**
 * A move was refused after its clips had left their tracks (`home`), which only
 * an edit made by a subscriber in between can cause. The editor's own step is
 * aborted. In the app's transaction there is none to abort, so each clip that no
 * track holds goes back to its old one, on its own: one whose place is taken
 * stops no other. Both go past a throwing adapter (#1224). Returns the error to
 * report for each clip: for one that could not go back, why.
 */
function takeBack(
  arrangement: Arrangement,
  own: boolean,
  moved: readonly { readonly clip: AnyClip; readonly home: TrackId }[],
  cause: unknown
): RefusedClip[] {
  if (own) callPastAdapter(arrangement, () => arrangement.abortTransaction());
  return moved.map(({ clip, home }) => {
    try {
      const isLost = !arrangement.getTracks().some((t) => t.clips.some((c) => c.id === clip.id));
      if (!own && isLost) {
        assertHeld(arrangement, home);
        updateTrackPastAdapter(arrangement, home, (t) => ({ ...t, clips: [...t.clips, clip] }));
      }
      return { clipId: clip.id, error: asError(cause) };
    } catch (err) {
      return { clipId: clip.id, error: asError(err) };
    }
  });
}

/** `updateTrack` does nothing for a track that is gone: a clip on its way there would be lost. */
function assertHeld(arrangement: Arrangement, trackId: TrackId): void {
  if (!arrangement.getTracks().some((t) => t.id === trackId)) throw trackGone(trackId);
}

const asError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)));

/** The error for a clip that cannot enter `to`, whose clips would be `clips` with it; or null. */
function entryError(to: ArrangementTrack, clips: readonly AnyClip[], clip: AnyClip): Error | null {
  const trackName = to.name || 'Untitled';
  const label = clip.name || clip.id;
  const others = clips.filter((c) => c.id !== clip.id);
  return (
    clipKindError(trackName, trackKind(to), clipKind(clip) === 'midi', label) ??
    clipOverlapError(trackName, others, clip, label)
  );
}

/**
 * A track has just entered without the clips it takes over (`from`: their ids
 * by the track that holds them): move them in, in one undo step (part of the
 * app's transaction when one is open). The page may have changed either track
 * from an event of the entry, so everything is read from the arrangement as it
 * is now. A clip that no longer fits is refused before anything changes, and
 * stays on its track. See `takeBack` for a refusal that comes later.
 */
export function takeOverClips(
  arrangement: Arrangement,
  declared: NewTrack,
  from: ReadonlyMap<TrackId, ReadonlySet<ClipId>>
): RefusedClip[] {
  const tracks = arrangement.getTracks();
  const to = tracks.find((t) => t.id === declared.id);
  const refused: RefusedClip[] = [];
  const moving: AnyClip[] = [];
  for (const clip of tracks.flatMap((t) => t.clips.filter((c) => from.get(t.id)?.has(c.id)))) {
    const error = to
      ? entryError(to, withMovedClips(declared, to.clips, [...moving, clip]), clip)
      : trackGone(declared.id);
    if (error) refused.push({ clipId: clip.id, error });
    else moving.push(clip);
  }
  if (moving.length === 0) return refused;

  const movingIds = new Set(moving.map((c) => c.id));
  const own = arrangement.inTransaction !== true;
  if (own) arrangement.beginTransaction();
  try {
    // The remove first, and on past an adapter's throw: as in moveClipToTrack.
    for (const fromId of from.keys()) {
      updateTrackPastAdapter(arrangement, fromId, (t) =>
        t.clips.some((c) => movingIds.has(c.id))
          ? { ...t, clips: t.clips.filter((c) => !movingIds.has(c.id)) }
          : t
      );
    }
    assertHeld(arrangement, declared.id);
    updateTrackPastAdapter(arrangement, declared.id, (t) => ({
      ...t,
      clips: withMovedClips(declared, t.clips, moving),
    }));
  } catch (err) {
    const homes = [...from].flatMap(([home, clipIds]) =>
      moving.filter((c) => clipIds.has(c.id)).map((clip) => ({ clip, home }))
    );
    return [...refused, ...takeBack(arrangement, own, homes, err)];
  }
  if (own) arrangement.commitTransaction();
  return refused;
}

const trackGone = (trackId: TrackId): Error =>
  new Error('track "' + trackId + '" is not in the arrangement');

/**
 * The clips a track holds (`held`) with those that move in, each after the
 * clips the page declared before it.
 *
 * An earlier clip declared without a length, whose file was loaded already,
 * got its full length at the entry, with the moved clip not there to cut it.
 * One that reaches a moved clip goes back to be loaded again, as it is now but
 * without its length: the arrangement cuts it where the moved clip starts, as
 * it does when the file arrives later.
 */
function withMovedClips(
  declared: NewTrack,
  held: readonly AnyClip[],
  moving: readonly AnyClip[]
): AnyClip[] {
  const lengthless = new Set(declared.clips.filter((c) => c.duration == null).map((c) => c.id));
  const kept = held.map((clip) =>
    lengthless.has(clip.id) && clipOverlapError('', moving, clip, '') ? toBeLoaded(clip) : clip
  );
  const order = declared.clips.map((c) => c.id);
  return moving.reduce<AnyClip[]>((clips, clip) => {
    const before = new Set(order.slice(0, order.indexOf(clip.id)));
    const at = clips.reduce((last, c, i) => (before.has(c.id) ? i + 1 : last), 0);
    return [...clips.slice(0, at), clip, ...clips.slice(at)];
  }, kept);
}

/** A clip as one still to be loaded, without a length; the clip itself when it names no file. */
function toBeLoaded(clip: AnyClip): AnyClip {
  if (clip.src == null) return clip;
  const { id, src, start, offset, name, color, gain, fadeIn, fadeOut, waveformData } = clip;
  return { id, src, start, offset, name, color, gain, fadeIn, fadeOut, waveformData };
}
