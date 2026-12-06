import { ticksPerBeat } from '@waveform-playlist/core';
import type { MeterEntry } from '@waveform-playlist/core';

/** Stripes are drawn from this many pixels a beat (inclusive). */
const MIN_STRIPE_PIXELS_PER_BEAT = 12;
/** Stripes are drawn below this many pixels a beat (exclusive). */
const MAX_STRIPE_PIXELS_PER_BEAT = 512;

/** The meter an empty meter list means: 4/4 from tick 0. */
const DEFAULT_METER_ENTRIES: readonly MeterEntry[] = [{ tick: 0, numerator: 4, denominator: 4 }];

export interface StripeRangeParams {
  meterEntries: readonly MeterEntry[];
  ticksPerPixel: number;
  ppqn: number;
  /** First visible pixel (inclusive). */
  startPixel: number;
  /** End of the visible range (exclusive). */
  endPixel: number;
  /** The pixel a tick is drawn at. Default `(tick) => Math.round(tick / ticksPerPixel)`. */
  pixelOf?: (tick: number) => number;
}

/** A striped beat, `[start, end)` in pixels. */
export interface StripeRange {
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
}

function isPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/** Index of the last entry at or before `tick`, or 0 when every entry is after it. */
function segmentIndexAt(entries: readonly MeterEntry[], tick: number): number {
  let low = 0;
  let high = entries.length - 1;
  let found = 0;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    if (entries[mid].tick <= tick) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}

/**
 * The striped beats of one segment that reach into the range: every even beat,
 * counted from the segment's first beat, to the next beat, clipped at the
 * segment's end. The first is the even beat at or before the range's start,
 * computed, not walked to.
 */
function segmentStripes(segment: StripeSegment, window: StripeWindow, out: StripeRange[]): void {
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
  for (let i = 0; i < count; i++) {
    const startTick = segment.start + (firstEven + 2 * i) * segment.ticksPerBeat;
    if (!(startTick < segment.end)) break;
    const start = window.pixelOf(startTick);
    const end = window.pixelOf(Math.min(startTick + segment.ticksPerBeat, segment.end));
    if (end > startPixel && start < endPixel) out.push({ start, end });
  }
}

/**
 * The beats `<daw-grid>` stripes in `[startPixel, endPixel)`: every other beat
 * of each meter segment, counted from the segment's first beat, as pixel ranges
 * sorted by start. A stripe that starts before the range and reaches into it is
 * included. A segment gets stripes only when its beat is 12 px or more and
 * under 512 px and its numerator is a whole number of 1 or more, and there are
 * none past `Number.MAX_SAFE_INTEGER` ticks, where the ruler draws no ticks
 * either. The work is bounded by the range and the meter entries in it.
 * Empty `meterEntries` mean 4/4 from tick 0; empty when the zoom or ppqn is not
 * a finite number above 0, or a bound is not a finite number.
 */
export function stripeRanges(params: StripeRangeParams): StripeRange[] {
  const { ticksPerPixel, ppqn, startPixel, endPixel } = params;
  if (
    !isPositiveFinite(ticksPerPixel) ||
    !isPositiveFinite(ppqn) ||
    !Number.isFinite(startPixel) ||
    !Number.isFinite(endPixel)
  ) {
    return [];
  }
  const entries = params.meterEntries.length > 0 ? params.meterEntries : DEFAULT_METER_ENTRIES;
  // Padded by a pixel's worth of ticks on each side: the pixel rule can move a
  // beat across either end.
  const window: StripeWindow = {
    startPixel,
    endPixel,
    startTick: (startPixel - 1) * ticksPerPixel,
    endTick: (endPixel + 1) * ticksPerPixel,
    pixelOf: params.pixelOf ?? ((tick) => Math.round(tick / ticksPerPixel)),
  };
  const out: StripeRange[] = [];
  // One turn per meter entry in view.
  for (
    let index = segmentIndexAt(entries, window.startTick);
    index < entries.length && entries[index].tick < window.endTick;
    index++
  ) {
    const meter = entries[index];
    const next = entries[index + 1];
    // A numerator the ruler refuses (core's `beatRulerSteps`) gets no ticks there, so no stripes.
    if (!Number.isInteger(meter.numerator) || meter.numerator < 1) continue;
    const beatTicks = ticksPerBeat([meter.numerator, meter.denominator], ppqn);
    const pixelsPerBeat = beatTicks / ticksPerPixel;
    if (
      !(pixelsPerBeat >= MIN_STRIPE_PIXELS_PER_BEAT && pixelsPerBeat < MAX_STRIPE_PIXELS_PER_BEAT)
    ) {
      continue;
    }
    const segment: StripeSegment = {
      start: meter.tick,
      // As core ends it: the ruler draws no ticks past 2^53 − 1 ticks.
      end: next ? next.tick : Number.MAX_SAFE_INTEGER,
      ticksPerBeat: beatTicks,
    };
    if (segment.end > segment.start) segmentStripes(segment, window, out);
  }
  return out;
}
