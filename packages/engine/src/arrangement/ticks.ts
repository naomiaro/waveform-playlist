/**
 * Clip ticks across engines.
 *
 * A clip's `startTick` is a count of an engine's ticks: its unit is that
 * engine's ppqn (ticks per quarter note). The arrangement outlives an engine,
 * so when an engine with another ppqn takes over, every stored tick is
 * converted to the new unit, in the current tracks and in every state the
 * arrangement can return to. The tick is the musical position: a clip whose
 * seconds are not on it at the new engine's tempo gets them from it.
 *
 * A clip that is still loading has a tick too, kept beside it (`ClipPlaces`).
 */

import { isLoadingClip, loadingClipSpan } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, LoadingClip } from '@waveform-playlist/core';
import type { ClipPlaces, CountedTick } from './places';

type Tracks = readonly ArrangementTrack[];
type AnyClip = AudioClip | LoadingClip;
type ClipChange = (clip: AnyClip) => AnyClip;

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
  change: ClipChange,
  mappedClips = new Map<AnyClip, AnyClip>()
): (tracks: Tracks) => Tracks {
  const mapped = new Map<ArrangementTrack, ArrangementTrack>();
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

type Seconds = number;

/** Gives a clip on `tick` the times of it, or keeps the clip when it is there. */
export type PlaceClip = <T extends AnyClip>(clip: T, tick: number) => T;

/** What an attaching engine worked out, kept once nothing has thrown. */
export interface NewPlaces {
  readonly ticks: Map<AnyClip, { tick: number; placedOn?: CountedTick }>;
  readonly clips: Map<AnyClip, AnyClip>;
}

/**
 * Whether a clip that starts nearest to the tick `nearest`, counted in `ppqn`,
 * is where it was placed, on `placedOn`. It started at most half a tick from
 * that one, and `nearest` is at most half a tick from where it starts: more
 * between them is another tempo.
 */
function isWherePlaced(nearest: number, placedOn: CountedTick, ppqn: number): boolean {
  const exact = (placedOn.tick * ppqn) / placedOn.ppqn;
  if (placedOn.ppqn === ppqn) return nearest === exact;
  return Math.abs(nearest - exact) <= (1 + ppqn / placedOn.ppqn) / 2;
}

/**
 * What an engine that attaches does to every state. A clip without a tick
 * gets the one nearest to its `start`. One that is where it was placed keeps
 * its seconds: counted in another ppqn than the last engine's (`fromPpqn`;
 * null when no engine has attached yet) its tick is the one nearest to them.
 * `place` gives any other clip the times of its tick.
 */
export function tickPreparer(
  timeBase: { ppqn: number; secondsToTicks(seconds: Seconds): number },
  fromPpqn: number | null,
  places: ClipPlaces,
  found: NewPlaces,
  place: PlaceClip
): (tracks: Tracks) => Tracks {
  const { ppqn } = timeBase;
  const from = fromPpqn ?? ppqn;
  const onTick = <T extends AnyClip>(clip: T, tick: number, placedOn?: CountedTick): T => {
    const next =
      isLoadingClip(clip) || clip.startTick === tick ? clip : { ...clip, startTick: tick };
    found.ticks.set(next, { tick, placedOn });
    return next;
  };
  /** On a rounded tick, at the times of it; the one that is not rounded is kept. */
  const placeOn = (clip: AnyClip, tick: number, placedOn: CountedTick): AnyClip => {
    const next = place(onTick(clip, tick, placedOn), tick);
    found.ticks.set(next, { tick, placedOn });
    return next;
  };
  return clipMapper((clip) => {
    const start = isLoadingClip(clip) ? loadingClipSpan(clip)?.start : clip.start;
    if (start === undefined) return clip;
    const nearest = timeBase.secondsToTicks(start);
    const tick = places.tickOf(clip);
    if (tick === undefined) return onTick(clip, nearest);
    const placedOn = places.placedOn(clip) ?? { tick, ppqn: from };
    if (from === ppqn) {
      return nearest === tick ? clip : place(clip, tick);
    }
    if (isWherePlaced(nearest, placedOn, ppqn)) return onTick(clip, nearest, placedOn);
    const beat = rescaleTick(placedOn.tick, placedOn.ppqn, ppqn);
    return placeOn(clip, beat, placedOn);
  }, found.clips);
}

/** A tick counted in `fromPpqn`, as the nearest tick in `toPpqn`. */
export function rescaleTick(tick: number, fromPpqn: number, toPpqn: number): number {
  return Math.round((tick * toPpqn) / fromPpqn);
}
