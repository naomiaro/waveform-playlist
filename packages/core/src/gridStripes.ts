import { isPositiveFinite } from './positiveFinite';
import { isValidPpqn } from './utils/tempoMeterRules';
import { meterSegmentsInRange } from './utils/musicalTicks';
import { ticksPerBeat } from './utils/beatsAndBars';
import type { MeterEntry } from './utils/meterDetection';
import type { TickAxis } from './utils/beatLines';

/** Stripes are drawn from this many pixels a beat (inclusive). */
const MIN_STRIPE_PIXELS_PER_BEAT = 12;
/** Stripes are drawn below this many pixels a beat (exclusive). */
const MAX_STRIPE_PIXELS_PER_BEAT = 512;

export interface BeatStripeRangeParams {
  meterEntries: readonly MeterEntry[];
  /** The zoom; with an `axis`, the typical one. */
  ticksPerPixel: number;
  /** Where the ticks are when they are not evenly spaced: a stripe under 12 px is left out then. */
  axis?: TickAxis;
  ppqn: number;
  /** First visible pixel (inclusive). */
  startPixel: number;
  /** End of the visible range (exclusive). */
  endPixel: number;
  /** The pixel a tick is drawn at. Default `(tick) => Math.round(tick / ticksPerPixel)`. */
  pixelOf?: (tick: number) => number;
}

/** A striped beat, `[start, end)` in pixels. */
export interface BeatStripeRange {
  start: number;
  end: number;
}

/** One meter segment, `[start, end)` in ticks; the last ends at `Number.MAX_SAFE_INTEGER`. */
interface StripeSegment {
  start: number;
  end: number;
  ticksPerBeat: number;
}

/** The range, padded in ticks, and the pixel rule of one call. */
interface StripeWindow {
  startPixel: number;
  endPixel: number;
  startTick: number;
  endTick: number;
  pixelOf: (tick: number) => number;
  axis?: TickAxis;
}

/**
 * The striped beats of one segment that reach into the range: every even beat,
 * counted from the segment's first beat, to the next beat, clipped at the
 * segment's end. The first is the even beat at or before the range's start,
 * computed, not walked to.
 */
function segmentStripes(
  segment: StripeSegment,
  window: StripeWindow,
  out: BeatStripeRange[]
): void {
  const { startPixel, endPixel } = window;
  const segmentEnd = Math.min(segment.end, window.endTick);
  const firstBeat = Math.max(
    0,
    Math.floor((window.startTick - segment.start) / segment.ticksPerBeat)
  );
  const firstEven = firstBeat - (firstBeat % 2);
  const lastBeat = Math.ceil((segmentEnd - segment.start) / segment.ticksPerBeat) - 1;
  // Counted loop: past 2^53, `firstEven + 2 * i` can repeat a value, and a
  // walk by `+= 2` would never end.
  const count = Math.floor((lastBeat - firstEven) / 2) + 1;
  const { axis } = window;
  for (let i = 0; i < count; i++) {
    const startTick = segment.start + (firstEven + 2 * i) * segment.ticksPerBeat;
    if (!(startTick < segment.end)) break;
    if (axis) {
      const pixel = axis.pixelAt(startTick);
      if (axis.pixelAt(startTick + segment.ticksPerBeat) - pixel < MIN_STRIPE_PIXELS_PER_BEAT) {
        // On to the next pixel: a very fast stretch has many beats in one.
        const beats = (axis.tickAt(pixel + 1) - startTick) / segment.ticksPerBeat;
        i += Math.max(0, Math.floor(beats / 2) - 1);
        continue;
      }
    }
    const start = window.pixelOf(startTick);
    const end = window.pixelOf(Math.min(startTick + segment.ticksPerBeat, segment.end));
    if (end > startPixel && start < endPixel) out.push({ start, end });
  }
}

/**
 * The grid's beat stripes in `[startPixel, endPixel)`: every other beat
 * of each meter segment, counted from the segment's first beat, as pixel ranges
 * sorted by start. A stripe that starts before the range and reaches into it is
 * included. A segment gets stripes only when its beat is 12 px or more and
 * under 512 px (at `ticksPerPixel`; with an `axis`, a beat under 12 px where it
 * is drawn has none either) and its numerator is a whole number of 1 or more, and there are
 * none past `Number.MAX_SAFE_INTEGER` ticks, where the ruler draws no ticks
 * either. The work is bounded by the range and the meter entries in it.
 * Empty `meterEntries` mean 4/4 from tick 0; empty when the zoom is not a
 * finite number above 0, `ppqn` is one `isValidPpqn` refuses, or a bound is not
 * a finite number.
 */
export function beatStripeRanges(params: BeatStripeRangeParams): BeatStripeRange[] {
  const { ticksPerPixel, ppqn, startPixel, endPixel, axis } = params;
  if (
    !isPositiveFinite(ticksPerPixel) ||
    !isValidPpqn(ppqn) ||
    !Number.isFinite(startPixel) ||
    !Number.isFinite(endPixel)
  ) {
    return [];
  }
  // Padded by a pixel's worth of ticks on each side: the pixel rule can move a
  // beat across either end.
  const tickAt = (pixel: number) => (axis ? axis.tickAt(pixel) : pixel * ticksPerPixel);
  const window: StripeWindow = {
    startPixel,
    endPixel,
    startTick: tickAt(startPixel - 1),
    endTick: tickAt(endPixel + 1),
    pixelOf:
      params.pixelOf ?? ((tick) => Math.round(axis ? axis.pixelAt(tick) : tick / ticksPerPixel)),
    ...(axis ? { axis } : {}),
  };
  const out: BeatStripeRange[] = [];
  // One turn per meter entry in view (core's segments, as the ruler reads them).
  for (const { meter, start, end } of meterSegmentsInRange(
    params.meterEntries,
    window.startTick,
    window.endTick
  )) {
    // A numerator the ruler refuses (core's `beatRulerSteps`) gets no ticks there, so no stripes.
    if (!Number.isInteger(meter.numerator) || meter.numerator < 1) continue;
    const beatTicks = ticksPerBeat([meter.numerator, meter.denominator], ppqn);
    const pixelsPerBeat = beatTicks / ticksPerPixel;
    if (
      !(pixelsPerBeat >= MIN_STRIPE_PIXELS_PER_BEAT && pixelsPerBeat < MAX_STRIPE_PIXELS_PER_BEAT)
    ) {
      continue;
    }
    // The last segment ends at 2^53 − 1 ticks, past which the ruler draws no ticks.
    const segment: StripeSegment = { start, end, ticksPerBeat: beatTicks };
    if (segment.end > segment.start) segmentStripes(segment, window, out);
  }
  return out;
}
