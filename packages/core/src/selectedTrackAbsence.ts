import type { TrackId } from './ids';

/**
 * The selected track of an editor that is shown again after it could not hear
 * its arrangement: a React provider in a hidden `<Activity>`, a
 * `<daw-editor>` out of the page. It is `null` when its track went meanwhile,
 * whatever took it away; else it is the id as it was.
 *
 * `hadTrack`: whether the id named a track when the absence began, or when it
 * was chosen during it. An id that named none then (`setTracks` had dropped
 * its track while the editor was shown) waits for its track, and is kept.
 */
export function selectedTrackAfterAbsence(
  selected: TrackId | null,
  hadTrack: boolean,
  hasTrack: (trackId: TrackId) => boolean
): TrackId | null {
  return selected !== null && hadTrack && !hasTrack(selected) ? null : selected;
}
