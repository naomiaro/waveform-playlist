/**
 * The loop's place on the timeline. It is kept in ticks, not rounded, and
 * stays on its beats when the tempo changes; its seconds are derived from
 * them, as a clip's `start` is from its `startTick`. Until the tempo changes
 * they are the seconds it was set to.
 */

import { clipTimeSeconds, clipTimeUnits } from '@waveform-playlist/core';

/** The tempo there is now. */
interface LoopTempo {
  ticksToSeconds(tick: number): number;
  secondsToTicks(seconds: number): number;
}

interface Point {
  readonly tick: number;
  readonly seconds: number;
}

/** A loop an engine leaves behind, counted in its ppqn. */
interface LeftLoop {
  readonly start: Point;
  readonly end: Point;
  readonly ppqn: number;
}

/**
 * The loop of the last engine on an arrangement, for the next one. That engine
 * is given the loop in seconds before it has the tempo they were made at, so
 * it could not find the beats itself. The clips' ticks stay in the arrangement
 * for the same reason.
 */
const leftLoops = new WeakMap<object, LeftLoop>();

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

  /** The engine is disposed: the next one on `arrangement` can take the loop over. */
  leave(arrangement: object, ppqn: number): void {
    if (this._start.tick === this._end.tick) return;
    leftLoops.set(arrangement, { start: this._start, end: this._end, ppqn });
  }

  /** The first loop this engine is given: the one left on `arrangement`, when
   *  it has the same seconds. Returns whether it was. */
  takeOver(arrangement: object, ppqn: number, start: number, end: number): boolean {
    const left = leftLoops.get(arrangement);
    leftLoops.delete(arrangement);
    if (!left || left.start.seconds !== start || left.end.seconds !== end) return false;
    const inPpqn = ({ tick, seconds }: Point) => ({ seconds, tick: (tick * ppqn) / left.ppqn });
    this._start = inPpqn(left.start);
    this._end = inPpqn(left.end);
    return true;
  }

  /** Where the beats are by the tempo there is, when that is not where the loop
   *  is and `after`, the tempo to come, moves them. (Where it does not, it can
   *  be one the adapter will refuse.) */
  beatsElsewhere(after: (tick: number) => number): { start: number; end: number } | null {
    const start = this._followed(this._start);
    const end = this._followed(this._end);
    if (start === this._start && end === this._end) return null;
    const isMoved = [start, end].some(
      ({ tick, seconds }) => clipTimeUnits(after(tick)) !== clipTimeUnits(seconds)
    );
    return isMoved ? { start: start.seconds, end: end.seconds } : null;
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
