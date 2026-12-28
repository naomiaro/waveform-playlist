/** Where the tempo of the timeline changes, for drawing clips over it. */

import { BEAT_UNITS_PER_QUARTER } from '@waveform-playlist/core';
import type { ClipSegment, TrackClip } from '@waveform-playlist/core';

/** A beat, in units of the beat grid, and its time. */
export interface TempoEdge {
  readonly units: number;
  readonly seconds: number;
}

/** The times a clip's box is drawn from. */
export type DrawnTimes = Pick<TrackClip, 'start' | 'duration'>;

/** The units of a step: a twelfth of a beat. Farther out, where a pixel is longer, a step is longer too. */
const STEP = BEAT_UNITS_PER_QUARTER / 12;
/** How far a tempo inside a part may move a sound: this part of a pixel, and at the
 *  closest zooms this many seconds, a thousandth of a sample. */
const EVEN_PIXELS = 1e-4;
export const EVEN_SECONDS = 2e-8;

const NONE: readonly TempoEdge[] = [];

export interface TempoView {
  /** The list of tempos: another object is another tempo. */
  tempos: object;
  /** The zoom, in units of the beat grid. */
  unitsPerPixel: number;
}

/**
 * The timeline in steps of a part of a beat, each cut again where the tempo changes
 * inside it, down to a unit, until it is even in each part for the zoom: also a
 * ramp is, in enough parts. One for all clips
 * of an editor: a cut in it costs the same for one clip and for many.
 */
export class TempoSteps {
  /** Another object after each change of the tempo or the steps. */
  stamp: object = {};
  private _tempos: object | null = null;
  private _step = STEP;
  /** The zoom the steps are cut for. They do for a zoom farther out too. */
  private _unitsPerPixel = Infinity;
  private readonly _starts = new Map<number, number>();
  private readonly _inside = new Map<number, readonly TempoEdge[]>();

  constructor(private readonly _secondsAt: (units: number) => number) {}

  /** Before each render: forgets the steps when the tempo is another one, or the zoom needs finer ones. */
  refresh({ tempos, unitsPerPixel }: TempoView): void {
    const step = STEP * 2 ** Math.max(0, Math.floor(Math.log2(unitsPerPixel / STEP)));
    const isFineEnough = step === this._step && unitsPerPixel >= this._unitsPerPixel;
    if (isFineEnough && tempos === this._tempos) return;
    this._tempos = tempos;
    this._step = step;
    this._unitsPerPixel = unitsPerPixel;
    this._starts.clear();
    this._inside.clear();
    this.stamp = {};
  }

  /** The edges of the parts from one unit to another, these two included. */
  edges(startUnits: number, endUnits: number): TempoEdge[] {
    const at = (units: number) => ({ units, seconds: this._secondsAt(units) });
    const edges: TempoEdge[] = [at(startUnits)];
    const add = (edge: TempoEdge) => {
      if (edge.units > startUnits && edge.units < endUnits) edges.push(edge);
    };
    for (let i = Math.floor(startUnits / this._step); i * this._step < endUnits; i++) {
      add(this._startOf(i));
      this._insideOf(i).forEach(add);
    }
    edges.push(at(endUnits));
    return edges;
  }

  private _startOf(index: number): TempoEdge {
    const units = index * this._step;
    const seconds = this._starts.get(index) ?? this._secondsAt(units);
    this._starts.set(index, seconds);
    return { units, seconds };
  }

  private _insideOf(index: number): readonly TempoEdge[] {
    const kept = this._inside.get(index);
    if (kept) return kept;
    const inside = this._cut(this._startOf(index), this._startOf(index + 1));
    this._inside.set(index, inside);
    return inside;
  }

  private _cut(from: TempoEdge, to: TempoEdge): readonly TempoEdge[] {
    // Not the middle: a tempo that changes and changes back around it leaves it in place.
    const units = Math.round(from.units + 0.382 * (to.units - from.units));
    if (units <= from.units || units >= to.units) return NONE;
    const seconds = this._secondsAt(units);
    const secondsPerUnit = (to.seconds - from.seconds) / (to.units - from.units);
    const even = from.seconds + secondsPerUnit * (units - from.units);
    const allowed = Math.max(EVEN_SECONDS, EVEN_PIXELS * this._unitsPerPixel * secondsPerUnit);
    if (!(Math.abs(seconds - even) > allowed)) return NONE;
    const edge = { units, seconds };
    return [...this._cut(from, edge), edge, ...this._cut(edge, to)];
  }
}

/** A place in a clip, in any unit, from the start of the part it plays, and its pixel. */
export interface ClipPoint {
  pixel: number;
  position: number;
}

/** How far joining steps into one segment may move a point between them. */
const JOINED_PIXELS = 1e-5;

/**
 * Steps of one tempo as one segment. It goes on for as long as it passes every
 * point on its way, so what each step may be off does not add up.
 */
function joined(steps: readonly ClipSegment[]): ClipSegment[] {
  const segments: ClipSegment[] = [];
  // The zooms, in pixels per unit, that pass every point of the last segment.
  let lowest = -Infinity;
  let highest = Infinity;
  for (const step of steps) {
    const last = segments[segments.length - 1];
    const isNext = last?.end === step.start && last.pixelEnd === step.pixelStart;
    const { start, pixelStart } = isNext ? last : step;
    let length = step.end - start;
    let zoom = (step.pixelEnd - pixelStart) / length;
    if (isNext && zoom >= lowest && zoom <= highest) {
      segments[segments.length - 1] = { ...step, start, pixelStart };
    } else {
      segments.push(step);
      length = step.end - step.start;
      zoom = (step.pixelEnd - step.pixelStart) / length;
      lowest = -Infinity;
      highest = Infinity;
    }
    lowest = Math.max(lowest, zoom - JOINED_PIXELS / length);
    highest = Math.min(highest, zoom + JOINED_PIXELS / length);
  }
  return segments;
}

/**
 * The segments between points, one for each stretch of even tempo, without what
 * lies before the first position or after `length`: a step rarely ends where the
 * audio of a clip starts or ends.
 */
export function segmentsBetween(points: readonly ClipPoint[], length: number): ClipSegment[] {
  const steps: ClipSegment[] = [];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const isEmpty = !(b.position > a.position && b.pixel > a.pixel);
    if (isEmpty || !(b.position > 0 && a.position < length)) continue;
    const start = Math.max(0, a.position);
    const end = Math.min(length, b.position);
    const pixelOf = (position: number) =>
      a.pixel + ((position - a.position) / (b.position - a.position)) * (b.pixel - a.pixel);
    steps.push({
      start,
      end,
      pixelStart: start === a.position ? a.pixel : pixelOf(start),
      pixelEnd: end === b.position ? b.pixel : pixelOf(end),
    });
  }
  return joined(steps);
}
