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
 * A clip that is still loading has a tick too. It is not a field of it (a
 * `LoadingClip` is what the app gave), but kept here, by clip object.
 */

import { isLoadingClip, loadingClipSpan } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, LoadingClip } from '@waveform-playlist/core';

type Tracks = readonly ArrangementTrack[];
type AnyClip = AudioClip | LoadingClip;
type ClipChange = (clip: AnyClip) => AnyClip;

/** The ticks of the loading clips of one arrangement, each with the ppqn it is counted in. */
export class LoadingTicks {
  private readonly _ticks = new WeakMap<LoadingClip, { tick: number; ppqn: number }>();

  /** The tick of `clip`, counted in `ppqn`; `undefined` when no engine has placed it. */
  get(clip: LoadingClip, ppqn: number): number | undefined {
    const known = this._ticks.get(clip);
    return known && rescaleTick(known.tick, known.ppqn, ppqn);
  }

  set(clip: LoadingClip, tick: number, ppqn: number): void {
    this._ticks.set(clip, { tick, ppqn });
  }

  /** Whether the tick of `clip` was counted in `ppqn`. */
  isCountedIn(clip: LoadingClip, ppqn: number): boolean {
    return this._ticks.get(clip)?.ppqn === ppqn;
  }

  /** `clip` at `start`, on the same tick. */
  moved(clip: LoadingClip, start: number): LoadingClip {
    const next = { ...clip, start };
    const known = this._ticks.get(clip);
    if (known) this._ticks.set(next, known);
    return next;
  }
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

type Seconds = number;

/** Gives a clip on `tick` the times of it, or keeps the clip when it is there. */
export type PlaceClip = <T extends AnyClip>(clip: T, tick: number) => T;

/**
 * What an engine that attaches does to every state: a clip without a tick
 * gets one from its `start`, and a tick counted in another engine's ppqn
 * (`fromPpqn`; null when no engine has attached yet) is converted to this
 * one's. `place` then gives a clip that is off its beat the times of it. A
 * clip whose tick was converted is not moved for one tick: only the rounding
 * differs, and the clip keeps the seconds it has. `newTicks` collects the
 * ticks loading clips get here, for the caller to keep once nothing has thrown.
 */
export function tickPreparer(
  timeBase: { ppqn: number; secondsToTicks(seconds: Seconds): number },
  fromPpqn: number | null,
  loadingTicks: LoadingTicks,
  newTicks: Map<LoadingClip, number>,
  place: PlaceClip
): (tracks: Tracks) => Tracks {
  const { ppqn } = timeBase;
  const placeOffBeat = <T extends AnyClip>(clip: T, tick: number, nearest: number, to: number) =>
    Math.abs(nearest - tick) > to ? place(clip, tick) : clip;
  return clipMapper((clip) => {
    if (isLoadingClip(clip)) {
      const start = loadingClipSpan(clip)?.start;
      if (start === undefined) return clip;
      const nearest = timeBase.secondsToTicks(start);
      const tick = loadingTicks.get(clip, ppqn);
      if (tick === undefined) {
        newTicks.set(clip, nearest);
        return clip;
      }
      return placeOffBeat(clip, tick, nearest, loadingTicks.isCountedIn(clip, ppqn) ? 0 : 1);
    }
    const nearest = timeBase.secondsToTicks(clip.start);
    if (clip.startTick === undefined) return { ...clip, startTick: nearest };
    const from = fromPpqn ?? ppqn;
    const startTick = rescaleTick(clip.startTick, from, ppqn);
    const counted = startTick === clip.startTick ? clip : { ...clip, startTick };
    return placeOffBeat(counted, startTick, nearest, from === ppqn ? 0 : 1);
  });
}

/** A tick counted in `fromPpqn`, as the nearest tick in `toPpqn`. */
export function rescaleTick(tick: number, fromPpqn: number, toPpqn: number): number {
  return Math.round((tick * toPpqn) / fromPpqn);
}
