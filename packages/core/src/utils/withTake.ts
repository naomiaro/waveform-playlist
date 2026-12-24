/**
 * A take added to the track it was recorded onto, as both editors do it
 * (#579, #859, #1067, #1119): React's `useIntegratedRecording` and dawcore's
 * `addRecordedClip` call this, so the two cannot disagree.
 */
import type { ClipId } from '../ids';
import type { ArrangementTrack, AudioClip } from '../types/clip';
import { carveTrackClipRange } from './carveClipRange';

/** What `withTake` returns: the arguments of the arrangement's `updateTrack`. */
export interface TrackWithTake {
  /** The track with the take added, after the carve. */
  track: ArrangementTrack;
  /** The ids for `updateTrack(…, { removedClips })`: the loading tails the carve dropped. */
  removedClips: ClipId[];
}

/**
 * The track with the take added: the take owns [start, start + duration) and
 * the clips it overlaps are trimmed, removed or split (`carveTrackClipRange`),
 * loading clips included, so the track has no overlap. The take goes last.
 * A loading tail left with less than a grid unit of its peaks is dropped and
 * listed in `removedClips` (#1067). The tail of a clip the take splits gets
 * an id that neither the take nor a clip of `tracks` holds (#1119): pass the
 * arrangement's tracks (`getTracks()`), since clip ids are unique in an
 * arrangement, not only on a track.
 *
 * Pure: nothing given is changed.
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
