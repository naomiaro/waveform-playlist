import { ticksPerBeat, ticksPerBar } from './beatsAndBars';
import { segmentTicks, type BeatRange, type BeatSegment } from './beatRuler';
import type { MeterEntry } from './meterDetection';
import type { TickAxis } from './beatLines';
import { resolveLabelCharWidth } from './rulerLabels';
import { isValidPpqn } from './tempoMeterRules';
import { isPositiveFinite } from '../positiveFinite';

export type { MeterEntry } from './meterDetection';

/**
 * The snap value of both editors: `'off'`; `'smart'`, the smallest step the
 * ruler on screen draws at the zoom; musical values (`'bar'` … `'1/64T'`), on
 * the musical grid of a tempo; time values (`'second'` … `'millisecond'`, and
 * `'sample'`, the nearest whole sample). `SNAP_TO_VALUES` lists them.
 */
export type SnapTo =
  | 'off'
  | 'smart'
  | 'bar'
  | 'beat'
  | '1/2'
  | '1/4'
  | '1/8'
  | '1/16'
  | '1/32'
  | '1/64'
  | '1/128'
  | '1/2T'
  | '1/4T'
  | '1/8T'
  | '1/16T'
  | '1/32T'
  | '1/64T'
  | 'second'
  | 'decisecond'
  | 'centisecond'
  | 'millisecond'
  | 'sample';

/**
 * Returns the tick interval for the given SnapTo value.
 *
 * Straight subdivisions (1/2, 1/4, 1/8, 1/16, 1/32, 1/64, 1/128) are always expressed as
 * fractions of a quarter note (ppqn), independent of the time signature
 * denominator.  Triplet subdivisions use × 2/3 of the corresponding straight
 * value.  'bar' and 'beat' depend on the `timeSignature` argument (the
 * caller passes the meter entry active at the position).
 * A value that is not musical (`'off'`, `'smart'`, a time value) or not a
 * `SnapTo` at all returns 0, and so does a `ppqn` that `isValidPpqn` refuses.
 */
export function snapToTicks(snapTo: SnapTo, timeSignature: [number, number], ppqn = 960): number {
  if (!isValidPpqn(ppqn)) return 0;
  const ts = timeSignature;
  switch (snapTo) {
    case 'bar':
      return ticksPerBar(ts, ppqn);
    case 'beat':
      return ticksPerBeat(ts, ppqn);
    case '1/2':
      return ppqn * 2;
    case '1/4':
      return ppqn;
    case '1/8':
      return ppqn / 2;
    case '1/16':
      return ppqn / 4;
    case '1/32':
      return ppqn / 8;
    case '1/64':
      return ppqn / 16;
    case '1/128':
      return ppqn / 32;
    case '1/2T':
      return Math.round((ppqn * 2 * 2) / 3);
    case '1/4T':
      return Math.round((ppqn * 2) / 3);
    case '1/8T':
      return Math.round((ppqn * 2) / 6);
    case '1/16T':
      return Math.round((ppqn * 2) / 12);
    case '1/32T':
      return Math.round((ppqn * 2) / 24);
    case '1/64T':
      return Math.round((ppqn * 2) / 48);
    default:
      return 0;
  }
}

/**
 * Three-tier tick hierarchy (the beats tiers are `beatRulerSteps`):
 *   major      — Bar lines (every bar, or every few bars when zoomed out). Labelled
 *                when the label fits, strongest grid lines.
 *   minor      — Beats or beat fractions. Beat ticks carry `bar.beat` labels at
 *                48 px a beat or more, when the label fits.
 *   minorMinor — The finest step. Never labelled.
 */
export type TickType = 'major' | 'minor' | 'minorMinor';

/** A single musical tick with rendering metadata. */
export interface MusicalTick {
  /** Pixel position of the tick in the timeline. */
  pixel: number;
  /** Three-tier type: major (bar), minor, minorMinor (finest step). */
  type: TickType;
  /** Present when the label is drawn. */
  label?: string;
  /** 0-based global bar index of the bar the tick is in. */
  barIndex: number;
  /** 0-based beat index within the tick's meter segment, present when the tick is on a beat. */
  beat?: number;
}

/** Result of computeMusicalTicks(). */
export interface MusicalTickData {
  ticks: MusicalTick[];
  pixelsPerQuarterNote: number;
}

/** Parameters for computeMusicalTicks(). */
export interface MusicalTickParams {
  meterEntries: readonly MeterEntry[];
  /**
   * Ticks per pixel (zoom level — lower value = more zoomed in). With an `axis`,
   * the typical one: it chooses the step for the whole timeline.
   */
  ticksPerPixel: number;
  /**
   * Where the ticks are when they are not evenly spaced (`songGrid` makes one for
   * a song of several tempos). A line closer than 12 px to those beside it is
   * left out: where the beats are too close that leaves the bar lines, and of
   * those every second, fourth … where they are too close as well.
   */
  axis?: TickAxis;
  /** First visible pixel (inclusive). */
  startPixel: number;
  /** End of the visible range (exclusive). */
  endPixel: number;
  /** Pulses per quarter note. Defaults to 960. */
  ppqn?: number;
  /**
   * The pixel a tick is drawn at. Default `(tick) => Math.round(tick / ticksPerPixel)`.
   * It must stay within one pixel of that place (of `axis.pixelAt(tick)` with an `axis`) and never decrease.
   */
  pixelOf?: (tick: number) => number;
  /** Width of one label character in pixels. Default 7; a value that is not a finite number above 0 means 7. */
  labelCharWidth?: number;
}

// Frozen: `meterSegmentsInRange` hands this entry to its callers, and a
// write to it would change 4/4 for every later call.
const DEFAULT_METER_ENTRIES: readonly MeterEntry[] = Object.freeze([
  Object.freeze({ tick: 0, numerator: 4, denominator: 4 }),
]);

/** The bars before each segment, per ppqn, for the entries as they were when counted. */
interface BarCounts {
  /** A copy of the entries the counts were made from. */
  snapshot: readonly MeterEntry[];
  byPpqn: Map<number, readonly number[]>;
}

/** Keyed by the `meterEntries` array, and checked against its values on every call. */
const barCountsCache = new WeakMap<readonly MeterEntry[], BarCounts>();

/** True when `entries` still holds the values of `snapshot` (an array changed in place does not). */
function sameEntries(snapshot: readonly MeterEntry[], entries: readonly MeterEntry[]): boolean {
  if (snapshot.length !== entries.length) return false;
  for (let index = 0; index < entries.length; index++) {
    const was = snapshot[index];
    const now = entries[index];
    if (
      was.tick !== now.tick ||
      was.numerator !== now.numerator ||
      was.denominator !== now.denominator
    ) {
      return false;
    }
  }
  return true;
}

/** The cache entry for `entries`, made again when its values changed since it was counted. */
function barCountsFor(entries: readonly MeterEntry[]): BarCounts {
  const known = barCountsCache.get(entries);
  if (known && sameEntries(known.snapshot, entries)) return known;
  const fresh: BarCounts = {
    snapshot: entries.map(({ tick, numerator, denominator }) => ({ tick, numerator, denominator })),
    byPpqn: new Map(),
  };
  barCountsCache.set(entries, fresh);
  return fresh;
}

/** Whole bars of a segment; a partial bar at its end is not counted, as `ticksToBarBeat` counts. */
function segmentBars(entries: readonly MeterEntry[], index: number, ppqn: number): number {
  const next = entries[index + 1];
  if (!next) return 0;
  const meter = entries[index];
  const barTicks = ticksPerBar([meter.numerator, meter.denominator], ppqn);
  const bars = Math.floor((next.tick - meter.tick) / barTicks);
  return isPositiveFinite(bars) ? bars : 0;
}

/**
 * The bars before each segment, counted once per `meterEntries` array and ppqn
 * while the array's values stay the same: checking them costs one comparison per
 * entry, no ticks.
 */
function barsBeforeEachSegment(entries: readonly MeterEntry[], ppqn: number): readonly number[] {
  const { byPpqn } = barCountsFor(entries);
  const cached = byPpqn.get(ppqn);
  if (cached) return cached;
  const offsets: number[] = [0];
  for (let index = 1; index < entries.length; index++) {
    offsets.push(offsets[index - 1] + segmentBars(entries, index - 1, ppqn));
  }
  byPpqn.set(ppqn, offsets);
  return offsets;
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

/** One meter segment that reaches into a tick range, from {@link meterSegmentsInRange}. */
export interface MeterSegmentInRange {
  /** The segment's entry; for an empty meter list a frozen 4/4 entry at tick 0, shared by every call. */
  meter: MeterEntry;
  /** The entry's index in the meter list. */
  index: number;
  /** The segment's first tick, the entry's `tick`. */
  start: number;
  /** Exclusive: the next entry's tick, or `Number.MAX_SAFE_INTEGER` for the last segment. */
  end: number;
  /** False for the last segment: no meter change follows it. */
  hasNext: boolean;
}

/**
 * The meter segments that reach into `[startTick, endTick)`, in order: the
 * segment of the last entry at or before `startTick` (the first entry's when
 * every entry is after it), then each entry before `endTick`. Found with a
 * binary search, then one step per segment in the range, so the work does not
 * depend on the entries before the range. Empty `meterEntries` mean 4/4 from
 * tick 0. Empty when either bound is `NaN`. The entries are sorted by `tick`,
 * as everywhere else.
 */
export function meterSegmentsInRange(
  meterEntries: readonly MeterEntry[],
  startTick: number,
  endTick: number
): MeterSegmentInRange[] {
  const segments: MeterSegmentInRange[] = [];
  if (Number.isNaN(startTick) || Number.isNaN(endTick)) return segments;
  const entries = meterEntries.length > 0 ? meterEntries : DEFAULT_METER_ENTRIES;
  for (
    let index = segmentIndexAt(entries, startTick);
    index < entries.length && entries[index].tick < endTick;
    index++
  ) {
    const next = entries[index + 1];
    segments.push({
      meter: entries[index],
      index,
      start: entries[index].tick,
      end: next ? next.tick : Number.MAX_SAFE_INTEGER,
      hasNext: next !== undefined,
    });
  }
  return segments;
}

/**
 * The ticks of the beats ruler whose pixel is in `[startPixel, endPixel)`, sorted
 * by pixel, with the tiers of `beatRulerSteps` per meter segment. Bars restart at
 * each segment; labels depend only on the tick, the zoom and the meter entries,
 * never on the range, so per-chunk calls give the same ticks as one call. The
 * work is bounded by the range and the meter entries in it. Empty when
 * `ticksPerPixel` is not a finite number above 0, `ppqn` is one `isValidPpqn`
 * refuses, or a bound is not a finite number. Empty `meterEntries` mean 4/4 from tick 0.
 */
export function computeMusicalTicks(params: MusicalTickParams): MusicalTickData {
  const { ticksPerPixel, startPixel, endPixel, ppqn = 960, axis } = params;
  if (
    !isPositiveFinite(ticksPerPixel) ||
    !isValidPpqn(ppqn) ||
    !Number.isFinite(startPixel) ||
    !Number.isFinite(endPixel)
  ) {
    return { ticks: [], pixelsPerQuarterNote: 0 };
  }
  const entries = params.meterEntries.length > 0 ? params.meterEntries : DEFAULT_METER_ENTRIES;
  const tickAt = (pixel: number) => (axis ? axis.tickAt(pixel) : pixel * ticksPerPixel);
  const range: BeatRange = {
    ticksPerPixel,
    startPixel,
    endPixel,
    startTick: tickAt(startPixel - 1),
    endTick: tickAt(endPixel + 1),
    pixelOf:
      params.pixelOf ?? ((tick) => Math.round(axis ? axis.pixelAt(tick) : tick / ticksPerPixel)),
    ...(axis ? { axis } : {}),
    labelCharWidth: resolveLabelCharWidth(params.labelCharWidth),
  };
  const barsBefore = barsBeforeEachSegment(entries, ppqn);
  const ticks: MusicalTick[] = [];
  // One turn per meter entry in view.
  for (const { meter, index, start, end, hasNext } of meterSegmentsInRange(
    entries,
    range.startTick,
    range.endTick
  )) {
    const segment: BeatSegment = {
      start,
      end,
      numerator: meter.numerator,
      ticksPerBeat: ticksPerBeat([meter.numerator, meter.denominator], ppqn),
      barsBefore: barsBefore[index],
      hasNext,
    };
    // Appended one by one: a spread of a large segment overflows the call stack.
    for (const tick of segmentTicks(segment, range)) ticks.push(tick);
  }
  return { ticks, pixelsPerQuarterNote: ppqn / ticksPerPixel };
}

/**
 * Convert an absolute tick to a 1-based bar.beat position, honoring meter
 * changes. Bars/beats are counted per meter segment (the same whole-bar count
 * `computeMusicalTicks` uses for the bars before a segment). Beat is
 * the integer beat the tick falls WITHIN (floor, 1-based) — a tick exactly on
 * a bar line is beat 1.
 *
 * Guards: empty `meterEntries` → treat as 4/4 from tick 0. A `ppqn` that
 * `isValidPpqn` refuses → returns `{ bar: 1, beat: 1 }` (the ppqn rule
 * `computeMusicalTicks` draws no ticks for).
 */
export function ticksToBarBeat(
  tick: number,
  meterEntries: readonly MeterEntry[],
  ppqn: number
): { bar: number; beat: number } {
  if (!isValidPpqn(ppqn)) return { bar: 1, beat: 1 };

  const entries =
    meterEntries.length > 0 ? meterEntries : [{ tick: 0, numerator: 4, denominator: 4 }];

  let barOffset = 0;
  for (let i = 0; i < entries.length; i++) {
    const meter = entries[i];
    const segmentStart = meter.tick;
    const segmentEnd = i + 1 < entries.length ? entries[i + 1].tick : Number.MAX_SAFE_INTEGER;
    const ts: [number, number] = [meter.numerator, meter.denominator];
    const tpBar = ticksPerBar(ts, ppqn);
    const tpBeat = ticksPerBeat(ts, ppqn);

    if (tick >= segmentStart && tick < segmentEnd) {
      const offset = tick - segmentStart;
      const barIndexInSegment = Math.floor(offset / tpBar);
      const beatInBar = Math.floor((offset % tpBar) / tpBeat);
      return { bar: barOffset + barIndexInSegment + 1, beat: beatInBar + 1 };
    }

    if (segmentEnd !== Number.MAX_SAFE_INTEGER) {
      const segmentLen = segmentEnd - segmentStart;
      barOffset += Math.floor(segmentLen / tpBar);
    }
  }

  // tick precedes the first meter entry (non-standard input) — fall back to
  // the first meter's math from its own start tick.
  const first = entries[0];
  const ts: [number, number] = [first.numerator, first.denominator];
  const tpBar = ticksPerBar(ts, ppqn);
  const tpBeat = ticksPerBeat(ts, ppqn);
  const offset = tick - first.tick;
  const barIndexInSegment = Math.floor(offset / tpBar);
  const beatInBar = Math.floor((offset % tpBar) / tpBeat);
  return { bar: barIndexInSegment + 1, beat: beatInBar + 1 };
}

/**
 * Snaps a tick position to the nearest grid boundary defined by `snapTo`.
 *
 * Finds the meter entry active at the tick position, then the BAR containing
 * the tick, and snaps relative to that bar's start: grid lines restart at
 * each bar line (the same rule as `@dawcore/transport`'s `quantizeTick` and
 * the drawn ruler grid), so odd meters stay aligned — in 7/8 at 960 PPQN a
 * quarter-note grid is 0, 960, 1920, 2880 and then the bar line at 3360,
 * never 3840. A subdivision longer than the bar leaves only the bar lines.
 * An exact tie snaps up; a tick already on a line stays put. Unlike
 * `quantizeTick`, the result is not rounded (a fractional grid size at an
 * unusual PPQN gives a fractional tick), triplet steps use the rounded
 * `snapToTicks` value, negative ticks are accepted (the lattice extends
 * backwards) and meter entries need not sit on bar boundaries of the
 * preceding meter (the next line is capped at the following entry).
 *
 * Returns the original tick unchanged when `snapTo` is not a musical value
 * (`'off'`, `'smart'`, a time value, or a string that is not a `SnapTo`), or
 * when `ppqn` is one `isValidPpqn` refuses.
 */
export function snapTickToGrid(
  tick: number,
  snapTo: SnapTo,
  meterEntries: readonly MeterEntry[],
  ppqn = 960
): number {
  if (snapTo === 'off') return tick;

  // Find the active meter entry for this tick, and where the next one starts
  let meter = meterEntries[0] ?? { tick: 0, numerator: 4, denominator: 4 };
  let nextEntryTick = Infinity;
  for (const entry of meterEntries) {
    if (entry.tick <= tick) {
      meter = entry;
    } else {
      nextEntryTick = entry.tick;
      break;
    }
  }

  const ts: [number, number] = [meter.numerator, meter.denominator];
  const gridSize = snapToTicks(snapTo, ts, ppqn);
  if (gridSize <= 0) return tick;

  const barLength = ticksPerBar(ts, ppqn);
  if (!(barLength > 0)) {
    // Degenerate entry (numerator 0): no bars to anchor to — plain snap from
    // the entry rather than a NaN that would flow into clip positions.
    return meter.tick + Math.round((tick - meter.tick) / gridSize) * gridSize;
  }

  // Snap within the bar containing the tick; the line after the bar's last
  // whole subdivision is the next bar line — or the next meter entry, when
  // a hand-built map puts one off the bar grid (the drawn grid ends the
  // segment there too).
  const barStart = meter.tick + Math.floor((tick - meter.tick) / barLength) * barLength;
  const previous = barStart + Math.floor((tick - barStart) / gridSize) * gridSize;
  const next = Math.min(previous + gridSize, barStart + barLength, nextEntryTick);
  return tick - previous < next - tick ? previous : next;
}
