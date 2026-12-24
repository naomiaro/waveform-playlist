/**
 * What an arrangement remembers of where its clips were placed, beside the
 * clips. By clip object: every state that holds a clip object shares it.
 *
 * - The tick of a clip that is still loading. It is not a field of the clip
 *   (a `LoadingClip` is what the app gave).
 * - The tick a clip was placed on, for one whose tick was converted to the
 *   ppqn of another engine since: a conversion rounds, and the next one
 *   starts from the tick that was not rounded.
 * - How far after a loading clip each clip of its track started, when the
 *   later of the two was placed. A tempo change moves starts and leaves
 *   lengths (#1062); audio that arrives after it is cut as if it had been
 *   there before.
 */

import { clipTimeUnits, isLoadingClip, loadingClipSpan } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, LoadingClip } from '@waveform-playlist/core';

type AnyClip = AudioClip | LoadingClip;

/** A tick and the ppqn it is counted in. */
export interface CountedTick {
  readonly tick: number;
  readonly ppqn: number;
}

/** A clip at the time it has now: a clip that is moved to another time is not it. */
const placeKey = (clip: AnyClip, start: number): string => `${start} ${clip.id}`;

/** A clip's start in grid units; `undefined` for a loading clip whose start is no time. */
function startUnits(clip: AnyClip): number | undefined {
  const start = isLoadingClip(clip) ? loadingClipSpan(clip)?.start : clip.start;
  return start === undefined ? undefined : clipTimeUnits(start);
}

/** Whether the audio of `clip` can turn out longer than the track now takes it to be. */
function canGrow(clip: LoadingClip): boolean {
  const span = loadingClipSpan(clip);
  if (!span || span.end === null || clip.duration == null) return true;
  return clipTimeUnits(span.end) < clipTimeUnits(span.start + clip.duration);
}

export class ClipPlaces {
  private readonly _ticks = new WeakMap<LoadingClip, number>();
  private readonly _placedOn = new WeakMap<AnyClip, CountedTick>();
  private readonly _gaps = new WeakMap<LoadingClip, ReadonlyMap<string, number>>();

  /** The tick of `clip`, counted in the ppqn of the last engine; `undefined` when it has none. */
  tickOf(clip: AnyClip): number | undefined {
    return isLoadingClip(clip) ? this._ticks.get(clip) : clip.startTick;
  }

  /** The tick `clip` was placed on; `undefined` when that is its tick. */
  placedOn(clip: AnyClip): CountedTick | undefined {
    return this._placedOn.get(clip);
  }

  /** `placedOn` is left out for a clip that is placed on `tick` itself. */
  set(clip: AnyClip, tick: number, placedOn?: CountedTick): void {
    if (isLoadingClip(clip)) this._ticks.set(clip, tick);
    if (placedOn) this._placedOn.set(clip, placedOn);
    else this._placedOn.delete(clip);
  }

  /**
   * `to` is `from` at the same place: a copy of it, or its loaded clip. Not
   * for a copy at another time or on another tick.
   */
  copy(from: AnyClip, to: AnyClip): void {
    if (startUnits(from) !== startUnits(to)) return;
    const tick = this.tickOf(from);
    if (isLoadingClip(to) || to.startTick === tick) {
      if (tick !== undefined) this.set(to, tick, this._placedOn.get(from));
    }
    const gaps = isLoadingClip(from) && this._gaps.get(from);
    if (gaps && isLoadingClip(to)) this._gaps.set(to, gaps);
  }

  /** How many grid units after `loading` the clip `other` was put; 0 or less: not after it. */
  gap(loading: LoadingClip, other: AnyClip): number {
    const start = startUnits(loading);
    const otherStart = startUnits(other);
    if (start === undefined || otherStart === undefined) return 0;
    return this._gapBetween(loading, start, other, otherStart);
  }

  private _gapBetween(loading: LoadingClip, start: number, other: AnyClip, at: number): number {
    return this._gaps.get(loading)?.get(placeKey(other, at)) ?? at - start;
  }

  /** The tempo changed: each of `moves` is a track before and after it, clip by clip. */
  tempoChanged(moves: ReadonlyMap<ArrangementTrack, ArrangementTrack>): void {
    const next = new Map<LoadingClip, Map<string, number>>();
    for (const [before, after] of moves) {
      if (!before.clips.some((clip) => isLoadingClip(clip) && canGrow(clip))) continue;
      const starts = before.clips.map(startUnits);
      const startsAfter = after.clips.map(startUnits);
      before.clips.forEach((loading, i) => {
        const moved = after.clips[i];
        const start = starts[i];
        if (!isLoadingClip(loading) || !isLoadingClip(moved) || start === undefined) return;
        if (!canGrow(loading)) return;
        const gaps = next.get(moved) ?? new Map<string, number>();
        next.set(moved, gaps);
        before.clips.forEach((other, j) => {
          const at = starts[j];
          const atAfter = startsAfter[j];
          if (at === undefined || atAfter === undefined) return;
          const gap = this._gapBetween(loading, start, other, at);
          if (!(gap > 0)) return;
          const key = placeKey(other, atAfter);
          gaps.set(key, Math.min(gap, gaps.get(key) ?? gap));
        });
      });
    }
    for (const [clip, gaps] of next) this._gaps.set(clip, gaps);
  }
}
