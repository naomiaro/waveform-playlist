/**
 * The loop's place on the timeline. It is kept in beats, and
 * stays on its beats when the tempo changes; its seconds are derived from
 * them, as a clip's `start` is from its `startBeat`. Until the tempo changes
 * they are the seconds it was set to.
 */

import { CLIP_TIME_LIMIT_SECONDS, clipTimeSeconds, clipTimeUnits } from '@waveform-playlist/core';
import type { SongTempo } from '@waveform-playlist/core';
import { beatAt } from './musicalTime';

interface Point {
  readonly beat: number;
  readonly seconds: number;
}

const ORIGIN: Point = { beat: 0, seconds: 0 };

export class LoopRegion {
  private _start = ORIGIN;
  private _end = ORIGIN;

  constructor(/** The tempo there is now. */ private readonly _tempo: () => SongTempo) {}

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
  canFollow({ beatToSeconds }: SongTempo): boolean {
    return [this._start, this._end].every(({ beat, seconds }) => {
      return beatToSeconds(beat) < CLIP_TIME_LIMIT_SECONDS || seconds >= CLIP_TIME_LIMIT_SECONDS;
    });
  }

  private _pointAt(seconds: number): Point {
    return { seconds, beat: beatAt(this._tempo(), seconds) };
  }

  /** The same point when the beat is where it was, on the grid of the clip times. */
  private _followed(point: Point): Point {
    const units = clipTimeUnits(this._tempo().beatToSeconds(point.beat));
    if (units === clipTimeUnits(point.seconds)) return point;
    return { ...point, seconds: clipTimeSeconds(units) };
  }
}
