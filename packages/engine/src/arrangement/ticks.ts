/**
 * Clip ticks across engines.
 *
 * A clip's `startTick` is a count of an engine's ticks: its unit is that
 * engine's ppqn (ticks per quarter note). The arrangement outlives an engine,
 * so when an engine with another ppqn takes over, every stored tick is
 * converted to the new unit, in the current tracks and in every state the
 * arrangement can return to. Times in seconds are not touched.
 */

import { isLoadingClip } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, LoadingClip } from '@waveform-playlist/core';

type Tracks = readonly ArrangementTrack[];
type AnyClip = AudioClip | LoadingClip;
type ClipChange = (clip: AnyClip) => AnyClip;

/** `change` for the loaded clips; a clip that is still loading (it has no tick) is left as it is. */
export function forLoadedClips(change: (clip: AudioClip) => AudioClip): ClipChange {
  return (clip) => (isLoadingClip(clip) ? clip : change(clip));
}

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
 */
export function clipMapper(change: ClipChange): (tracks: Tracks) => Tracks {
  const mapped = new Map<ArrangementTrack, ArrangementTrack>();
  const mappedClips = new Map<AnyClip, AnyClip>();
  const mapClip: ClipChange = (clip) => {
    const known = mappedClips.get(clip);
    if (known) return known;
    const next = change(clip);
    mappedClips.set(clip, next);
    return next;
  };
  const mapTrack = (track: ArrangementTrack): ArrangementTrack => {
    const known = mapped.get(track);
    if (known) return known;
    const next = withClips(track, mapClip);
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

/**
 * What an engine that attaches does to every state: a clip without a
 * `startTick` gets one from its `start`, and a tick counted in another
 * engine's ppqn (`fromPpqn`; null when no engine has attached yet) is
 * converted to this one's. Times in seconds are not touched.
 */
export function tickPreparer(
  timeBase: { ppqn: number; secondsToTicks(seconds: number): number },
  fromPpqn: number | null
): (tracks: Tracks) => Tracks {
  return clipMapper(
    forLoadedClips((clip) => {
      if (clip.startTick === undefined) {
        const startTick = timeBase.secondsToTicks(clip.start);
        return { ...clip, startTick };
      }
      if (fromPpqn === null || fromPpqn === timeBase.ppqn) return clip;
      const startTick = rescaleTick(clip.startTick, fromPpqn, timeBase.ppqn);
      return startTick === clip.startTick ? clip : { ...clip, startTick };
    })
  );
}

/** A tick counted in `fromPpqn`, as the nearest tick in `toPpqn`. */
export function rescaleTick(tick: number, fromPpqn: number, toPpqn: number): number {
  return Math.round((tick * toPpqn) / fromPpqn);
}
