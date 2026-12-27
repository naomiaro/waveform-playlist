/**
 * The loop's place on the timeline. It is kept in ticks, not rounded, and
 * stays on its beats when the tempo changes; its seconds are derived from
 * them, as a clip's `start` is from its `startTick`. Until the tempo changes
 * they are the seconds it was set to.
 */

import { CLIP_TIME_LIMIT_SECONDS, clipTimeSeconds, clipTimeUnits } from '@waveform-playlist/core';

/** The tempo there is now. */
interface LoopTempo {
  ticksToSeconds(tick: number): number;
  secondsToTicks(seconds: number): number;
}

interface Point {
  readonly tick: number;
  readonly seconds: number;
}

const ORIGIN: Point = { tick: 0, seconds: 0 };

export class LoopRegion {
  private _start = ORIGIN;
  private _end = ORIGIN;

  constructor(private readonly _tempo: LoopTempo) {}

  get start(): number {
    return this._start.seconds;
  }

  get end(): number {
    return this._end.seconds;
  }

  set(start: number, end: number): void {
    const from = this._pointAt(start);
    this._end = this._pointAt(end);
    this._start = from;
  }

  /** The tempo has changed. Returns whether the loop's seconds have. */
  followTempo(): boolean {
    const start = this._followed(this._start);
    const end = this._followed(this._end);
    const moved = start !== this._start || end !== this._end;
    this._start = start;
    this._end = end;
    return moved;
  }

  /** Whether another tempo keeps both ends before the limit of clip times; an end that is past it already may be. */
  canFollow(ticksToSeconds: (tick: number) => number): boolean {
    return [this._start, this._end].every(({ tick, seconds }) => {
      return ticksToSeconds(tick) < CLIP_TIME_LIMIT_SECONDS || seconds >= CLIP_TIME_LIMIT_SECONDS;
    });
  }

  private _pointAt(seconds: number): Point {
    return { seconds, tick: this._tempo.secondsToTicks(seconds) };
  }

  /** The same point when the tick is where it was, on the grid of the clip times. */
  private _followed(point: Point): Point {
    const units = clipTimeUnits(this._tempo.ticksToSeconds(point.tick));
    if (units === clipTimeUnits(point.seconds)) return point;
    return { ...point, seconds: clipTimeSeconds(units) };
  }
}
