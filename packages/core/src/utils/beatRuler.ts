/**
 * The beats ruler: which tick tiers a zoom uses, and the ticks and labels of one
 * meter segment in a range. The work is bounded by the range, never by the
 * timeline's length. `computeMusicalTicks` (musicalTicks.ts) finds the segments
 * in view and calls `segmentTicks` for each.
 */
import type { MusicalTick, TickType } from './musicalTicks';
import { estimateLabelWidth, labelStride } from './rulerLabels';
import { isPositiveFinite } from '../positiveFinite';
import { MIN_TICK_GAP_PX, drawnLines, hasRoom, type BeatLines, type TickAxis } from './beatLines';

/** The tick tiers of one zoom in one meter. */
export interface BeatRulerSteps {
  /** Spacing of consecutive ticks, in beats. */
  stepBeats: number;
  /** Steps between minor ticks, a whole number; 0 when there is no minor tier. */
  minorEvery: number;
  /** Steps between major ticks, a whole number. */
  majorEvery: number;
  /** Beat ticks carry `bar.beat` labels (48 px a beat or more). */
  labelBeats: boolean;
}

/** Smallest gap between two drawn bar labels, in pixels (the 4/4 bar at 12 px a beat). */
const MIN_BAR_LABEL_GAP_PX = 48;

/** Pixels per beat from which beat ticks carry `bar.beat` labels. */
const LABEL_BEATS_MIN_PX = 48;

/** Pixels per beat of the "every 4 bars" row; below it `f` grows from 8. */
const GROUP_ROW_MIN_PX = 6;

/** The largest power of two a group or a bar count may reach. */
const MAX_POWER_OF_TWO = 2 ** 1023;

/** Digit-count bands searched for a segment's last drawn label (numbers below 10^16). */
const MAX_LABEL_BANDS = 16;

interface FineRow {
  /** Smallest pixels per beat the row is used at. */
  min: number;
  stepBeats: number;
  /** Beats between minor ticks; 0 for none. */
  minorBeats: number;
}

/** The rows from 12 px a beat up, finest first; the first whose `min` is reached wins. */
const FINE_ROWS: readonly FineRow[] = [
  { min: 896, stepBeats: 1 / 32, minorBeats: 1 / 8 },
  { min: 512, stepBeats: 1 / 16, minorBeats: 1 / 4 },
  { min: 256, stepBeats: 1 / 8, minorBeats: 1 / 2 },
  { min: 96, stepBeats: 1 / 4, minorBeats: 1 },
  { min: 48, stepBeats: 1 / 2, minorBeats: 1 },
  { min: 12, stepBeats: 1, minorBeats: 0 },
];

/**
 * The smallest power of two `k` from `first` with `k * unitPx >= 12`, or 0 when
 * it would pass 2^1023. Ends in at most 1024 turns: `k` doubles until it passes
 * the cap (2^1024 is Infinity).
 */
function powerOfTwoReaching(unitPx: number, first: number): number {
  for (let k = first; k <= MAX_POWER_OF_TWO; k *= 2) {
    if (k * unitPx >= MIN_TICK_GAP_PX) return k;
  }
  return 0;
}

/** True when `beats` divides a bar of `numerator` beats or is a whole number of bars. */
function fitsBar(beats: number, numerator: number): boolean {
  return numerator % beats === 0 || beats % numerator === 0;
}

/**
 * True when a minor tier of `minorBeats` is drawn: it fits the bar and is not a
 * multiple of the major step (whose ticks would all be majors, as in 1/4).
 */
function minorTierFits(minorBeats: number, majorBeats: number, numerator: number): boolean {
  return minorBeats > 0 && fitsBar(minorBeats, numerator) && minorBeats % majorBeats !== 0;
}

/**
 * The tiers below 12 px a beat. The group (`groupBeats`, the minorMinor step) is
 * kept when it fits the bar, with a minor tier when `minorBeats` fits the bar
 * too and a major every `majorBars` bars. Otherwise ticks fall on every `f'`-th
 * bar line, `f'` the smallest power of two keeping them 12 px apart, with a major
 * every 4 of them and no minor tier.
 */
function coarseSteps(
  groupBeats: number,
  minorBeats: number,
  majorBars: number,
  numerator: number,
  pixelsPerBeat: number
): BeatRulerSteps | null {
  if (fitsBar(groupBeats, numerator)) {
    return {
      stepBeats: groupBeats,
      minorEvery: minorTierFits(minorBeats, majorBars * numerator, numerator)
        ? minorBeats / groupBeats
        : 0,
      majorEvery: (majorBars * numerator) / groupBeats,
      labelBeats: false,
    };
  }
  const bars = powerOfTwoReaching(numerator * pixelsPerBeat, 1);
  if (bars === 0) return null;
  return { stepBeats: bars * numerator, minorEvery: 0, majorEvery: 4, labelBeats: false };
}

/**
 * The tick tiers for `pixelsPerBeat` (pixels per beat of the meter's
 * denominator) in a bar of `numerator` beats. The ticks of one segment are 12 px
 * or more apart. Null when `pixelsPerBeat` is not a finite number above 0, the
 * numerator is not a whole number of 1 or more, or a power of two would pass 2^1023.
 */
export function beatRulerSteps(pixelsPerBeat: number, numerator: number): BeatRulerSteps | null {
  if (!isPositiveFinite(pixelsPerBeat) || !Number.isInteger(numerator) || numerator < 1) {
    return null;
  }
  const row = FINE_ROWS.find((candidate) => pixelsPerBeat >= candidate.min);
  if (row) {
    return {
      stepBeats: row.stepBeats,
      minorEvery: row.minorBeats / row.stepBeats,
      majorEvery: numerator / row.stepBeats,
      labelBeats: pixelsPerBeat >= LABEL_BEATS_MIN_PX,
    };
  }
  if (pixelsPerBeat >= GROUP_ROW_MIN_PX) return coarseSteps(2, 4, 4, numerator, pixelsPerBeat);
  // f from 8 with f / 2 beats 12 px or more: f × (p / 2) >= 12.
  const f = powerOfTwoReaching(pixelsPerBeat / 2, 8);
  if (f === 0) return null;
  return coarseSteps(f / 2, 0, f, numerator, pixelsPerBeat);
}

/** One meter segment, `[start, end)` in ticks, as `computeMusicalTicks` hands it over. */
export interface BeatSegment {
  start: number;
  /** Exclusive: the next entry's tick, or `Number.MAX_SAFE_INTEGER` for the last segment. */
  end: number;
  numerator: number;
  ticksPerBeat: number;
  /** Bars of the segments before this one. */
  barsBefore: number;
  /** False for the last segment: no meter change follows it. */
  hasNext: boolean;
}

/** The range and pixel rule shared by every segment of one call. */
export interface BeatRange {
  ticksPerPixel: number;
  /** Inclusive. */
  startPixel: number;
  /** Exclusive. */
  endPixel: number;
  /** The pixel range in ticks, padded by one pixel's worth on each side. */
  startTick: number;
  endTick: number;
  pixelOf: (tick: number) => number;
  /** Where the ticks are when they are not evenly spaced. */
  axis?: TickAxis;
  labelCharWidth: number;
}

/** What every tick of one segment is measured against. */
interface SegmentLayout {
  segment: BeatSegment;
  range: BeatRange;
  steps: BeatRulerSteps;
  pixelsPerBeat: number;
  stepTicks: number;
  /** Major-label stride for a label of this text, the same for every text of its length. */
  strideOf: (text: string) => number;
}

/** The lines of a segment on an uneven axis. `steps` are those of the segment. */
export function beatLinesOf(
  segment: Pick<BeatSegment, 'start' | 'numerator' | 'ticksPerBeat'>,
  steps: BeatRulerSteps,
  axis: TickAxis
): BeatLines {
  return {
    axis,
    start: segment.start,
    stepTicks: steps.stepBeats * segment.ticksPerBeat,
    linesPerBar: Math.max(1, segment.numerator / steps.stepBeats),
  };
}

function labelWidth(layout: SegmentLayout, text: string): number {
  return estimateLabelWidth(text, layout.range.labelCharWidth);
}

/** True when a label fits the beat it stands on, line `n`; without `n`, a beat at the zoom. */
function fitsBeatGap(layout: SegmentLayout, text: string, n?: number): boolean {
  const { axis } = layout.range;
  const width = labelWidth(layout, text);
  if (!axis || n === undefined) return width <= layout.pixelsPerBeat;
  const tick = tickOf(layout, n);
  return width <= axis.pixelAt(tick + layout.segment.ticksPerBeat) - axis.pixelAt(tick);
}

/** The least distance from a bar label to the next one, in pixels. */
function barLabelGap(layout: SegmentLayout, text: string): number {
  return Math.max(MIN_BAR_LABEL_GAP_PX, labelWidth(layout, text));
}

/** True when the label of line `n` reaches the first bar of the next segment: an uneven axis asks each label. */
function reachesNextSegment(layout: SegmentLayout, n: number, text: string): boolean {
  const { segment, range } = layout;
  if (!range.axis || !segment.hasNext) return false;
  const gap = range.axis.pixelAt(segment.end) - range.axis.pixelAt(tickOf(layout, n));
  return gap < barLabelGap(layout, text);
}

/** True when bar label `index`, counted in drawn labels, has room on an uneven axis. */
function hasLabelRoom(layout: SegmentLayout, index: number, stride: number, text: string): boolean {
  const { axis } = layout.range;
  if (!axis) return true;
  const spacing = stride * layout.steps.majorEvery * layout.stepTicks;
  return hasRoom(axis, layout.segment.start, spacing, index, barLabelGap(layout, text));
}

function tickOf(layout: SegmentLayout, n: number): number {
  // n = 0 is the segment's first bar, also when a step is too large to be finite.
  return n === 0 ? layout.segment.start : layout.segment.start + n * layout.stepTicks;
}

function barText(layout: SegmentLayout, barInSegment: number): string {
  return `${layout.segment.barsBefore + barInSegment + 1}`;
}

function beatText(layout: SegmentLayout, barInSegment: number, beatInBar: number): string {
  return `${barText(layout, barInSegment)}.${beatInBar + 1}`;
}

/** Bar (in the segment) and beat (in the bar) of tick `n`, and whether it is on a beat. */
function positionOf(layout: SegmentLayout, n: number) {
  const beats = n * layout.steps.stepBeats;
  const bar = Math.floor(beats / layout.segment.numerator);
  return { beats, bar, beatInBar: beats - bar * layout.segment.numerator };
}

function makeLayout(
  segment: BeatSegment,
  range: BeatRange,
  steps: BeatRulerSteps,
  pixelsPerBeat: number
): SegmentLayout {
  const majorGapPx = steps.majorEvery * steps.stepBeats * pixelsPerBeat;
  const strides = new Map<number, number>();
  const strideOf = (text: string): number => {
    const known = strides.get(text.length);
    if (known !== undefined) return known;
    const minPx = Math.max(MIN_BAR_LABEL_GAP_PX, estimateLabelWidth(text, range.labelCharWidth));
    const stride = labelStride(majorGapPx, minPx);
    strides.set(text.length, stride);
    return stride;
  };
  return {
    segment,
    range,
    steps,
    pixelsPerBeat,
    stepTicks: steps.stepBeats * segment.ticksPerBeat,
    strideOf,
  };
}

/**
 * The tick index of the segment's last drawn bar label, or -1. Searched per band
 * of equal digit count from the top, at most 16 bands: the stride is constant in
 * a band, so its last drawn label is at the largest multiple of the stride in it.
 */
function lastBarLabelN(layout: SegmentLayout, lastN: number): number {
  const { majorEvery, stepBeats } = layout.steps;
  const { barsBefore, numerator } = layout.segment;
  const barsPerMajor = (majorEvery * stepBeats) / numerator;
  const lastMajor = Math.floor(lastN / majorEvery);
  const numberOf = (m: number) => barsBefore + m * barsPerMajor + 1;
  let digits = String(numberOf(lastMajor)).length;
  for (let band = 0; band < MAX_LABEL_BANDS && digits >= 1; band++, digits--) {
    const mLow = Math.max(0, Math.ceil((10 ** (digits - 1) - 1 - barsBefore) / barsPerMajor));
    const mHigh = Math.min(lastMajor, Math.floor((10 ** digits - 2 - barsBefore) / barsPerMajor));
    if (mHigh >= mLow) {
      const stride = layout.strideOf(String(numberOf(mHigh)));
      const m = stride > 0 ? Math.floor(mHigh / stride) * stride : -1;
      if (m >= mLow) return m * majorEvery;
    }
    if (mLow === 0) break;
  }
  return -1;
}

/**
 * The largest beat (0-based, 1 or more) up to `lastBeat` in bar `barInSegment`
 * whose label fits one beat gap, or -1. A label's width grows with its beat
 * number, so the search is per band of beat-number digits.
 */
function lastFittingBeat(layout: SegmentLayout, barInSegment: number, lastBeat: number): number {
  let digits = String(lastBeat + 1).length;
  for (let band = 0; band < MAX_LABEL_BANDS && digits >= 1; band++, digits--) {
    const high = Math.min(lastBeat, 10 ** digits - 2);
    const low = Math.max(1, 10 ** (digits - 1) - 1);
    if (high >= low && fitsBeatGap(layout, beatText(layout, barInSegment, high))) return high;
  }
  return -1;
}

/**
 * The tick index of the segment's last drawn beat label, or -1. The label before
 * a beat label is never longer than it (`b` before `b.2`, `b.9` before `b.10`),
 * so a beat label is drawn exactly when its own text fits. Bars whose numbers
 * have as many digits fit the same beats, so after the last bar only the last
 * bar of each shorter band is tried.
 */
function lastBeatLabelN(layout: SegmentLayout): number {
  const { start, end, numerator, ticksPerBeat, barsBefore } = layout.segment;
  const lastBeatInSegment = Math.ceil((end - start) / ticksPerBeat) - 1;
  let bar = Math.floor(lastBeatInSegment / numerator);
  let lastBeat = lastBeatInSegment - bar * numerator;
  for (let band = 0; band <= MAX_LABEL_BANDS && bar >= 0; band++) {
    const beat = lastBeat >= 1 ? lastFittingBeat(layout, bar, lastBeat) : -1;
    if (beat >= 1) return (bar * numerator + beat) / layout.steps.stepBeats;
    // No beat after the bar line: the bar before. No beat fits: the last bar with
    // fewer digits.
    const digits = String(barsBefore + bar + 1).length;
    bar = lastBeat >= 1 ? 10 ** (digits - 1) - 2 - barsBefore : bar - 1;
    lastBeat = numerator - 1;
  }
  return -1;
}

/**
 * The tick index of the segment's last drawn label (bar or beat, the later) when
 * it starts less than 48 px, or its own width, before the next segment's first
 * bar, else -1.
 */
function droppedLabelN(layout: SegmentLayout, lastN: number): number {
  const barN = lastBarLabelN(layout, lastN);
  const beatN = layout.steps.labelBeats ? lastBeatLabelN(layout) : -1;
  const n = Math.max(barN, beatN);
  if (n < 0) return -1;
  const { bar, beatInBar } = positionOf(layout, n);
  const text = n === barN ? barText(layout, bar) : beatText(layout, bar, beatInBar);
  const { pixelOf } = layout.range;
  const gap = pixelOf(layout.segment.end) - pixelOf(tickOf(layout, n));
  return gap < Math.max(MIN_BAR_LABEL_GAP_PX, labelWidth(layout, text)) ? n : -1;
}

/** Tick `n` of the segment at `pixel`: its tier, bar, beat and drawn label. */
function describeTick(layout: SegmentLayout, n: number, pixel: number, droppedN: number) {
  const { majorEvery, minorEvery, labelBeats } = layout.steps;
  const { beats, bar, beatInBar } = positionOf(layout, n);
  const onBeat = Number.isInteger(beats);
  const base = {
    pixel,
    barIndex: layout.segment.barsBefore + bar,
    ...(onBeat ? { beat: beats } : {}),
  };
  if (n % majorEvery === 0) {
    const text = barText(layout, bar);
    const stride = layout.strideOf(text);
    const drawn =
      stride > 0 &&
      (n / majorEvery) % stride === 0 &&
      n !== droppedN &&
      hasLabelRoom(layout, n / majorEvery / stride, stride, text) &&
      !reachesNextSegment(layout, n, text);
    return { ...base, type: 'major' as TickType, ...(drawn ? { label: text } : {}) };
  }
  const type: TickType = minorEvery > 0 && n % minorEvery === 0 ? 'minor' : 'minorMinor';
  // A beat that is a bar line is a major tick, handled above.
  if (labelBeats && onBeat && n !== droppedN) {
    const text = beatText(layout, bar, beatInBar);
    const before = beatInBar === 1 ? barText(layout, bar) : beatText(layout, bar, beatInBar - 1);
    const beatLines = 1 / layout.steps.stepBeats;
    if (
      fitsBeatGap(layout, text, n) &&
      fitsBeatGap(layout, before, n - beatLines) &&
      !reachesNextSegment(layout, n, text)
    ) {
      return { ...base, type, label: text };
    }
  }
  return { ...base, type };
}

/**
 * The ticks of one meter segment whose pixel is in `[startPixel, endPixel)`, in
 * order. Tick `n` is at `start + n * stepBeats * ticksPerBeat`; `n` runs over the
 * indices the padded tick range and the segment's end allow, so the work is
 * bounded by the range. Labels depend only on the tick, the zoom and the meter
 * entries, never on the range.
 */
export function segmentTicks(segment: BeatSegment, range: BeatRange): MusicalTick[] {
  const segmentLength = segment.end - segment.start;
  if (!(segmentLength > 0)) return [];
  const pixelsPerBeat = segment.ticksPerBeat / range.ticksPerPixel;
  const steps = beatRulerSteps(pixelsPerBeat, segment.numerator);
  if (!steps) return [];
  const layout = makeLayout(segment, range, steps, pixelsPerBeat);
  const { stepTicks } = layout;

  const lastN = Math.max(0, Math.ceil(segmentLength / stepTicks) - 1);
  const { axis } = range;
  const droppedN = segment.hasNext && !axis ? droppedLabelN(layout, lastN) : -1;
  // The first and last tick inside the padded range: the padding is what keeps a
  // tick the pixel rule moves across `startPixel` or `endPixel`.
  const nFirst = Math.max(0, Math.ceil((range.startTick - segment.start) / stepTicks));
  const nLast = Math.min(lastN, Math.floor((range.endTick - segment.start) / stepTicks));
  const ticks: MusicalTick[] = [];
  if (axis) {
    for (const n of drawnLines(beatLinesOf(segment, steps, axis), nFirst, nLast)) {
      const pixel = range.pixelOf(tickOf(layout, n));
      if (range.startPixel <= pixel && pixel < range.endPixel) {
        ticks.push(describeTick(layout, n, pixel, droppedN));
      }
    }
    return ticks;
  }
  let previous = -1;
  // Counted loop: past 2^53, `nFirst + i` can repeat a value, which is skipped.
  for (let i = 0; i <= nLast - nFirst; i++) {
    const n = nFirst + i;
    if (n === previous) continue;
    previous = n;
    const tick = tickOf(layout, n);
    // `lastN` keeps n × step under the segment's length; this catches a product
    // that rounds up onto the next segment's first tick.
    if (!(tick < segment.end)) continue;
    const pixel = range.pixelOf(tick);
    if (range.startPixel <= pixel && pixel < range.endPixel) {
      ticks.push(describeTick(layout, n, pixel, droppedN));
    }
  }
  return ticks;
}
