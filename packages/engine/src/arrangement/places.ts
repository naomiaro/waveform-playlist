/**
 * What an arrangement remembers of where its clips were placed, beside the
 * clips. By clip object: every state that holds a clip object shares it.
 *
 * - The beat of an audio clip that is still loading. It is not a field of the clip
 *   (a `LoadingClip` is what the app gave).
 * - Where the clip started before each tempo change since it was placed. A
 *   tempo change moves starts on a track in beats and leaves the lengths of
 *   audio (#1062); audio that arrives after it is cut as if it had been there before, where the next clip
 *   started when the later of the two was placed (`gap`).
 *
 * A clip is placed when it comes in or gets another start by an edit. A copy
 * at the same start (another name, its audio arrived, the same track given
 * again) is the clip that was there: `copy` takes over what is known of it.
 */

import {
  clipTimeUnits,
  isLoadingClip,
  isLoadingMidiClip,
  loadingClipSpan,
} from '@waveform-playlist/core';
import type { ArrangementTrack, TrackClip, LoadingClip } from '@waveform-playlist/core';
import { isSameBeat } from './midiClips';

type AnyClip = TrackClip | LoadingClip;

/** Where a clip started in one period, and in those before it back to `since`. */
interface PastStart {
  readonly period: number;
  readonly start: number;
  readonly since: number;
  readonly older: PastStart | undefined;
}

/** A clip's start in grid units; `undefined` for a loading clip whose start is no time. */
function startUnits(clip: AnyClip): number | undefined {
  const start = isLoadingClip(clip) ? loadingClipSpan(clip)?.start : clip.start;
  return start === undefined ? undefined : clipTimeUnits(start);
}

/** Whether `given` has the beat of the clip that was there. */
export const isOnSameBeat = (was: AnyClip, given: TrackClip): boolean =>
  !isLoadingClip(was) && isSameBeat(was.startBeat, given.startBeat);

export const isSameStart = (was: AnyClip, given: TrackClip): boolean =>
  startUnits(was) === startUnits(given);

export class ClipPlaces {
  private readonly _beats = new WeakMap<LoadingClip, number>();
  private readonly _past = new WeakMap<AnyClip, PastStart>();
  /**
   * Tempo changes with no clip placed in between are one: only then does a
   * new period begin, so a tempo slider leaves no trail.
   */
  private _period = 0;

  /** The beat `clip` starts on; `undefined` for a loading clip whose start is no time. */
  beatOf(clip: AnyClip): number | undefined {
    // A MIDI clip has its beat as a field, while it loads too.
    return isLoadingClip(clip) && !isLoadingMidiClip(clip) ? this._beats.get(clip) : clip.startBeat;
  }

  set(clip: LoadingClip, beat: number): void {
    this._beats.set(clip, beat);
  }

  /** `to` is a copy of `from`, or its loaded clip. One at another start is placed there now. */
  copy(from: AnyClip, to: AnyClip): void {
    if (startUnits(from) !== startUnits(to)) return;
    const beat = this.beatOf(from);
    if (beat !== undefined && isLoadingClip(to)) this.set(to, beat);
    const past = this._past.get(from);
    if (past) this._past.set(to, past);
  }

  /** An edit made `after` of `before`: the clips it left at their starts are the same ones. */
  copyTrack(before: ArrangementTrack, after: ArrangementTrack): void {
    const byId = new Map(before.clips.map((clip) => [clip.id, clip]));
    for (const clip of after.clips) {
      const from = byId.get(clip.id);
      if (from && from !== clip) this.copy(from, clip);
    }
  }

  /** How many grid units after `loading` the clip `other` was put; 0 or less: not after it. */
  gap(loading: LoadingClip, other: AnyClip): number {
    const period = Math.max(this._placedIn(loading), this._placedIn(other));
    const start = this._startIn(period, loading);
    const otherStart = this._startIn(period, other);
    return start === undefined || otherStart === undefined ? 0 : otherStart - start;
  }

  private _placedIn(clip: AnyClip): number {
    return this._past.get(clip)?.since ?? this._period;
  }

  private _startIn(period: number, clip: AnyClip): number | undefined {
    for (let past = this._past.get(clip); past; past = past.older) {
      if (past.period === period) return past.start;
    }
    return startUnits(clip);
  }

  /** The tempo changed: each of `clips` is a clip before and after it. */
  tempoChanged(clips: ReadonlyArray<readonly [AnyClip, AnyClip]>): void {
    // Only audio that is still to come asks where a clip was.
    if (!clips.some(([clip]) => isLoadingClip(clip))) return;
    const isAnyNew = clips.some(([clip]) => !this._past.has(clip));
    for (const [before, after] of clips) {
      const older = this._past.get(before);
      const start = startUnits(before);
      const past =
        isAnyNew && start !== undefined
          ? { period: this._period, start, since: older?.since ?? this._period, older }
          : older;
      if (past) this._past.set(after, past);
    }
    if (isAnyNew) this._period++;
  }
}
