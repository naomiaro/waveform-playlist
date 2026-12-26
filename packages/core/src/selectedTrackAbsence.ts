import type { TrackId } from './ids';

/**
 * Which track is still selected, after an absence of the editor or a change of
 * its arrangement: `null` when the id had a track and has none now, else the
 * id as it was. An id that had no track (`setTracks` dropped it while the
 * editor was shown) waits for its track, and is kept.
 *
 * After an absence, in which the editor could not hear its arrangement (a
 * React provider in a hidden `<Activity>`, a `<daw-editor>` out of the page),
 * `hadTrack` is whether the id named a track when the absence began, or when
 * it was chosen during it. Whatever took the track away counts.
 *
 * After a change, `hadTrack` is whether the change's `removedTrackIds` lists
 * the id: `setTracks` lists none, so it keeps the selection.
 */
export function selectedTrackAfterAbsence(
  selected: TrackId | null,
  hadTrack: boolean,
  hasTrack: (trackId: TrackId) => boolean
): TrackId | null {
  return selected !== null && hadTrack && !hasTrack(selected) ? null : selected;
}
