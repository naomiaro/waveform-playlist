/**
 * Changing clips in every state an arrangement holds: the current tracks and
 * those an undo, a redo or an abort goes back to.
 */

import { timebaseOf } from '@waveform-playlist/core';
import type { ArrangementTrack, LoadingClip, Timebase, TrackClip } from '@waveform-playlist/core';

type Tracks = readonly ArrangementTrack[];
type AnyClip = TrackClip | LoadingClip;
type ClipChange = (clip: AnyClip) => AnyClip;
/** By the timebase of the track that holds the clip. */
export type PlaceChange = (clip: AnyClip, timebase: Timebase) => AnyClip;

/**
 * What clips were changed to. One clip can be on a track in seconds now and in
 * beats in an undo state (the step set the timebase): then it becomes two.
 */
export type MappedClips = Readonly<Record<Timebase, Map<AnyClip, AnyClip>>>;

export const noMappedClips = (): MappedClips => ({ seconds: new Map(), beats: new Map() });

/** Each clip before and after the change. */
export const movesOf = ({ seconds, beats }: MappedClips): ReadonlyArray<[AnyClip, AnyClip]> => [
  ...seconds,
  ...beats,
];

/** The track with `change` applied to each clip; the same track when no clip changed. */
export function withClips(track: ArrangementTrack, change: ClipChange): ArrangementTrack {
  let changed = false;
  const clips = track.clips.map((clip) => {
    const next = change(clip);
    if (next !== clip) changed = true;
    return next;
  });
  return changed ? { ...track, clips } : track;
}

/**
 * A function that applies `change` to every clip of a tracks array. It
 * remembers each track it has mapped, so states that shared a track object
 * go on sharing one, and each clip, so a clip that two states hold in two
 * track objects (the track before and after another clip was added to it)
 * stays one object: the adapter's `_playsTheSame` and the purge's walk
 * (`sameTrackFields`) compare loaded clips by object (#996). It
 * returns the same array when nothing in it changed, and one new array for
 * states that shared one: an undo of the mix alone is told by it.
 * `mappedClips` is every clip it has mapped, and what to.
 */
export function clipMapper(
  change: PlaceChange,
  audio: Timebase,
  mappedClips: MappedClips
): (tracks: Tracks) => Tracks {
  const mapped = new Map<ArrangementTrack, ArrangementTrack>();
  const mapClip = (clip: AnyClip, timebase: Timebase): AnyClip => {
    const known = mappedClips[timebase].get(clip);
    if (known) return known;
    const next = change(clip, timebase);
    mappedClips[timebase].set(clip, next);
    return next;
  };
  const mapTrack = (track: ArrangementTrack): ArrangementTrack => {
    const known = mapped.get(track);
    if (known) return known;
    const timebase = timebaseOf(track, audio);
    const next = withClips(track, (clip) => mapClip(clip, timebase));
    mapped.set(track, next);
    return next;
  };
  const mappedArrays = new Map<Tracks, Tracks>();
  return (tracks) => {
    const known = mappedArrays.get(tracks);
    if (known) return known;
    const mapping = tracks.map(mapTrack);
    const next = mapping.some((track, i) => track !== tracks[i]) ? mapping : tracks;
    mappedArrays.set(tracks, next);
    return next;
  };
}
