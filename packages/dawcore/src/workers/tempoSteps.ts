/** Where the tempo of the timeline changes, for drawing clips over it. */

import type { ClipSegment } from '@waveform-playlist/core';
import { sameValues } from './segments';

export interface TempoEdge {
  readonly tick: number;
  readonly seconds: number;
}

/** Ticks of a step. Farther out, where a pixel is longer, a step is longer too. */
const STEP = 80;
/** How far a tempo inside a part may move a sound: this part of a pixel, and at the
 *  closest zooms this many seconds, a thousandth of a sample. */
const EVEN_PIXELS = 1e-4;
export const EVEN_SECONDS = 2e-8;

const NONE: readonly TempoEdge[] = [];

export interface TempoView {
  /** What the page gave to convert with. Others are another tempo. */
  callbacks: readonly unknown[];
  ticksPerPixel: number;
  /** The ticks on screen. */
  from: number;
  to: number;
}

/**
 * The timeline in steps of a few ticks, each cut again where the tempo changes
 * inside it, down to a tick, until it is even in each part for the zoom: the editor can only
 * ask for the seconds of a tick, and has no list of changes. One for all clips
 * of an editor: a cut in it costs the same for one clip and for many.
 */
export class TempoSteps {
  /** Another object after each change of the tempo or the steps. */
  stamp: object = {};
  private _callbacks: readonly unknown[] = [];
  private _step = STEP;
  /** The zoom the steps are cut for. They do for a zoom farther out too. */
  private _ticksPerPixel = Infinity;
  private readonly _starts = new Map<number, number>();
  private readonly _inside = new Map<number, readonly TempoEdge[]>();

  constructor(private readonly _secondsAt: (tick: number) => number) {}

  /**
   * Before each render: forgets the steps when the tempo is another one. The page
   * can change it behind the same callbacks, so the start of every step is asked
   * again, and what is inside those on screen: a change there can leave both ends
   * where they were. Farther out than a pixel a step, it moves nothing by a pixel.
   */
  refresh({ callbacks, ticksPerPixel, from, to }: TempoView): void {
    const step = STEP * 2 ** Math.max(0, Math.floor(Math.log2(ticksPerPixel / STEP)));
    const isFineEnough = step === this._step && ticksPerPixel >= this._ticksPerPixel;
    const isSame = isFineEnough && sameValues(callbacks, this._callbacks);
    if (isSame && this._startsHold() && (ticksPerPixel > STEP || this._insidesHold(from, to))) {
      return;
    }
    this._callbacks = callbacks;
    this._step = step;
    this._ticksPerPixel = ticksPerPixel;
    this._starts.clear();
    this._inside.clear();
    this.stamp = {};
  }

  /** The edges of the parts from one tick to another, these two included. */
  edges(startTick: number, endTick: number): TempoEdge[] {
    const at = (tick: number) => ({ tick, seconds: this._secondsAt(tick) });
    const edges: TempoEdge[] = [at(startTick)];
    const add = (edge: TempoEdge) => {
      if (edge.tick > startTick && edge.tick < endTick) edges.push(edge);
    };
    for (let i = Math.floor(startTick / this._step); i * this._step < endTick; i++) {
      add(this._startOf(i));
      this._insideOf(i).forEach(add);
    }
    edges.push(at(endTick));
    return edges;
  }

  private _startOf(index: number): TempoEdge {
    const tick = index * this._step;
    const seconds = this._starts.get(index) ?? this._secondsAt(tick);
    this._starts.set(index, seconds);
    return { tick, seconds };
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
    const tick = Math.round(from.tick + 0.382 * (to.tick - from.tick));
    if (tick <= from.tick || tick >= to.tick) return NONE;
    const seconds = this._secondsAt(tick);
    const secondsPerTick = (to.seconds - from.seconds) / (to.tick - from.tick);
    const even = from.seconds + secondsPerTick * (tick - from.tick);
    const allowed = Math.max(EVEN_SECONDS, EVEN_PIXELS * this._ticksPerPixel * secondsPerTick);
    if (!(Math.abs(seconds - even) > allowed)) return NONE;
    const edge = { tick, seconds };
    return [...this._cut(from, edge), edge, ...this._cut(edge, to)];
  }

  private _startsHold(): boolean {
    for (const [index, seconds] of this._starts) {
      if (!Object.is(this._secondsAt(index * this._step), seconds)) return false;
    }
    return true;
  }

  private _insidesHold(from: number, to: number): boolean {
    for (const [index, kept] of this._inside) {
      if ((index + 1) * this._step <= from || index * this._step >= to) continue;
      const now = this._cut(this._startOf(index), this._startOf(index + 1));
      const holds =
        now.length === kept.length &&
        now.every(
          ({ tick, seconds }, i) => tick === kept[i].tick && Object.is(seconds, kept[i].seconds)
        );
      if (!holds) return false;
    }
    return true;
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
 * lies before the first position or after `length`: a tick is rarely where the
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
