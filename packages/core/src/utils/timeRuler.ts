/**
 * The time ruler: which tick steps a zoom uses, where each tick falls and which
 * ticks carry a label. The work is bounded by the visible range, never by the
 * timeline's length.
 */
import type { TickType } from './musicalTicks';
import { MIN_TICK_GAP_PX, drawnLines, hasRoom, type BeatLines } from './beatLines';
import { estimateLabelWidth, labelStride, resolveLabelCharWidth } from './rulerLabels';
import { rulerTickSample, stepHasWholeSamples } from './rulerTickSample';
import { isPositiveFinite } from '../positiveFinite';

/** A step of `num / den` seconds, a reduced fraction of positive integers. */
export interface RulerStep {
  num: number;
  den: number;
}

/** The three tick steps of a zoom, and the decimals its labels print. */
export interface TimeRulerSteps {
  major: RulerStep;
  minor: RulerStep;
  minorMinor: RulerStep;
  /** Decimals of the minor step, used by every label. */
  digits: number;
}

/** A tick of the time ruler. */
export interface TimeTick {
  /** Pixel position on the timeline. */
  pixel: number;
  /** The tick's time in seconds. */
  seconds: number;
  type: TickType;
  /** Present when the label is drawn: major and minor ticks only. */
  label?: string;
}

/** Where seconds are drawn when they are not evenly spaced (a `TimelineAxis` of even bars is one). */
export interface SecondsAxis {
  readonly pixelAtSeconds: (seconds: number) => number;
  readonly secondsAtPixel: (pixel: number) => number;
}

/** Parameters for {@link computeTimeTicks}. */
export interface TimeTickParams {
  /** The zoom; with a `secondsAxis`, the typical one, which chooses the steps for the whole timeline. */
  samplesPerPixel: number;
  /**
   * Where the seconds are when they are not evenly spaced (`timeGrid` makes one). A
   * line closer than 12 px to those beside it is left out, as `computeMusicalTicks`
   * does: that leaves the major lines, and of those every second, fourth …
   */
  secondsAxis?: SecondsAxis;
  sampleRate: number;
  /** Width of the whole timeline in pixels. */
  width: number;
  /** First visible pixel (inclusive). */
  startPixel: number;
  /** End of the visible range (exclusive). */
  endPixel: number;
  /** Width of one label character in pixels. Default 7; a value that is not a finite number above 0 means 7. */
  labelCharWidth?: number;
}

interface TimeRulerRow {
  /** Smallest pixels per second the row is used at. */
  min: number;
  major: RulerStep;
  minor: RulerStep;
  minorMinor: RulerStep;
  digits: number;
}

const SECONDS_PER_DAY = 86400;
const SECONDS_PER_HOUR = 3600;

/** Smallest pixel gap of a day step below the last row of the table. */
const MIN_DAY_STEP_PX = 24;

/** Doublings of the day step tried below the last row. */
const MAX_DAY_DOUBLINGS = 1024;

/** Largest number of decimals {@link formatRulerTime} prints. */
const MAX_DIGITS = 20;

function step(num: number, den = 1): RulerStep {
  return { num, den };
}

function row(
  min: number,
  major: RulerStep,
  minor: RulerStep,
  minorMinor: RulerStep,
  digits: number
): TimeRulerRow {
  return { min, major, minor, minorMinor, digits };
}

/** Rows from the finest zoom to the coarsest; the first whose `min` is reached wins. */
const TIME_RULER_ROWS: readonly TimeRulerRow[] = [
  row(6_400_000, step(1, 10_000), step(1, 50_000), step(1, 200_000), 5),
  row(2_800_000, step(1, 2000), step(1, 20_000), step(1, 100_000), 5),
  row(640_000, step(1, 1000), step(1, 5000), step(1, 20_000), 4),
  row(280_000, step(1, 200), step(1, 2000), step(1, 10_000), 4),
  row(56_000, step(1, 200), step(1, 400), step(1, 2000), 4),
  row(32_000, step(1, 20), step(1, 200), step(1, 1000), 3),
  row(7_600, step(1, 20), step(1, 100), step(1, 200), 2),
  row(5_600, step(1, 20), step(1, 40), step(1, 200), 3),
  row(2_800, step(1, 10), step(1, 20), step(1, 100), 2),
  row(720, step(1, 2), step(1, 10), step(1, 20), 1),
  row(560, step(1, 2), step(1, 4), step(1, 20), 2),
  row(240, step(1), step(1, 2), step(1, 10), 1),
  row(64, step(5), step(1), step(1, 2), 0),
  row(56, step(5), step(5, 2), step(1, 2), 1),
  row(24, step(30), step(5), step(1), 0),
  row(4.8, step(60), step(15), step(5), 0),
  row(2.4, step(60), step(30), step(10), 0),
  row(1.6, step(300), step(60), step(15), 0),
  row(32 / 30, step(300), step(60), step(30), 0),
  row(28 / 30, step(300), step(150), step(30), 0),
  row(22 / 60, step(900), step(300), step(60), 0),
  row(24 / 300, step(3600), step(900), step(300), 0),
  row(24 / 600, step(3600), step(1800), step(600), 0),
  row(24 / 900, step(18000), step(3600), step(900), 0),
  row(32 / 1800, step(18000), step(3600), step(1800), 0),
  row(24 / 1800, step(18000), step(9000), step(1800), 0),
  row(24 / 3600, step(86400), step(21600), step(3600), 0),
  row(24 / 21600, step(604800), step(86400), step(21600), 0),
];

/**
 * Below the last row (or where no row's minorMinor is one sample or more):
 * `{ 4f, 2f, f }` days, `f` the smallest power of two from 1 whose days are
 * 24 px or more and one sample or more. Null when 4f days is not a finite
 * number of seconds (f above about 2^1005).
 */
function dayRulerSteps(pixelsPerSecond: number, sampleRate: number): TimeRulerSteps | null {
  const dayPx = SECONDS_PER_DAY * pixelsPerSecond;
  const tooFine = (days: number) =>
    days * dayPx < MIN_DAY_STEP_PX ||
    !stepHasWholeSamples(step(days * SECONDS_PER_DAY), sampleRate);
  let days = 1;
  for (let turn = 0; turn < MAX_DAY_DOUBLINGS && tooFine(days); turn++) days *= 2;
  const majorSeconds = 4 * days * SECONDS_PER_DAY;
  if (!Number.isFinite(majorSeconds)) return null;
  return {
    major: step(majorSeconds),
    minor: step(2 * days * SECONDS_PER_DAY),
    minorMinor: step(days * SECONDS_PER_DAY),
    digits: 0,
  };
}

/**
 * The tick steps for a zoom of `pixelsPerSecond` (`sampleRate / samplesPerPixel`)
 * at `sampleRate`. Every minorMinor step is 22 px or more long at the zoom and
 * one whole sample or more: zoomed in past the row whose minorMinor is the last
 * of one sample or more, that row is kept, so every tick is a sample a clip can
 * start at (at 48000 Hz the finest step is 1/20000 s, 2.4 samples). Ticks are
 * drawn on whole samples, so two drawn ticks can be up to one sample closer
 * than the step: where that step is not a whole number of samples and one
 * sample is several pixels wide, a drawn gap can be under 22 px (at 192 kHz
 * the 10 µs step is 1.92 samples, and its ticks fall 1 or 2 samples apart). Null unless
 * `pixelsPerSecond` and `sampleRate` are finite numbers above 0.
 */
export function timeRulerSteps(pixelsPerSecond: number, sampleRate: number): TimeRulerSteps | null {
  if (!isPositiveFinite(pixelsPerSecond) || !isPositiveFinite(sampleRate)) return null;
  const found = TIME_RULER_ROWS.find(
    (candidate) =>
      candidate.min <= pixelsPerSecond && stepHasWholeSamples(candidate.minorMinor, sampleRate)
  );
  if (!found) return dayRulerSteps(pixelsPerSecond, sampleRate);
  return {
    major: { ...found.major },
    minor: { ...found.minor },
    minorMinor: { ...found.minorMinor },
    digits: found.digits,
  };
}

function pad2(value: number | bigint): string {
  return value < 10 ? `0${value}` : String(value);
}

/**
 * `seconds × 10^digits` rounded to a whole number, half up, from the double's
 * exact value: the double is `mantissa × 2^exponent`, so the product is exact in
 * BigInt. Used where the product is past `Number.MAX_SAFE_INTEGER`, where a
 * double product has lost the units; `seconds` is then above 1e-5 (digits are
 * 20 at most), a normal double with the implicit leading 1.
 */
function exactUnits(seconds: number, digits: number): bigint {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, seconds);
  const bits = view.getBigUint64(0);
  const mantissa = (bits & ((1n << 52n) - 1n)) | (1n << 52n);
  const exponent = Number((bits >> 52n) & 0x7ffn) - 1075;
  const scaled = mantissa * 10n ** BigInt(digits);
  if (exponent >= 0) return scaled << BigInt(exponent);
  const divisor = 1n << BigInt(-exponent);
  return (2n * scaled + divisor) / (2n * divisor);
}

/** The label of `units` (seconds × 10^digits) past the safe integers, in BigInt. */
function formatUnits(units: bigint, digits: number): string {
  const scale = 10n ** BigInt(digits);
  const whole = units / scale;
  const fraction = digits > 0 ? `.${String(units % scale).padStart(digits, '0')}` : '';
  const secs = pad2(whole % 60n);
  if (whole < BigInt(SECONDS_PER_HOUR)) return `${whole / 60n}:${secs}${fraction}`;
  const minutes = pad2((whole % BigInt(SECONDS_PER_HOUR)) / 60n);
  return `${whole / BigInt(SECONDS_PER_HOUR)}:${minutes}:${secs}${fraction}`;
}

/**
 * A ruler label: `m:ss` below an hour, `h:mm:ss` from an hour (hours keep counting
 * past a day), with `.` and `digits` decimals when `digits` is above 0. The time
 * is rounded to `digits` decimals first: `Math.round(seconds × 10^digits)` while
 * that product is a safe integer, and beyond it the double's exact value
 * rounded half up, so every digit printed is the double's own (`(1.5, 16)` is
 * `0:01.5000000000000000`). Returns `''` when `seconds` is not a finite number
 * of 0 or more, or `digits` is not a whole number from 0 to 20.
 */
export function formatRulerTime(seconds: number, digits: number): string {
  if (
    !Number.isFinite(seconds) ||
    seconds < 0 ||
    !Number.isInteger(digits) ||
    digits < 0 ||
    digits > MAX_DIGITS
  ) {
    return '';
  }
  const scale = 10 ** digits;
  const units = Math.round(seconds * scale);
  if (units > Number.MAX_SAFE_INTEGER) return formatUnits(exactUnits(seconds, digits), digits);
  const fractionUnits = units % scale;
  const whole = (units - fractionUnits) / scale;
  const fraction = digits > 0 ? `.${String(fractionUnits).padStart(digits, '0')}` : '';
  const secs = pad2(whole % 60);
  if (whole < SECONDS_PER_HOUR) return `${Math.floor(whole / 60)}:${secs}${fraction}`;
  const minutes = pad2(Math.floor((whole % SECONDS_PER_HOUR) / 60));
  return `${Math.floor(whole / SECONDS_PER_HOUR)}:${minutes}:${secs}${fraction}`;
}

/** How many minorMinor steps make one `of` step: a whole number in every row. */
function stepsPer(of: RulerStep, minorMinor: RulerStep): number {
  return Math.round((of.num * minorMinor.den) / (of.den * minorMinor.num));
}

/**
 * The smallest drawn pixel gap between two ticks of `of`, a whole number. Two
 * ticks are at least the step's whole samples apart (1102 for a step of
 * 1102.5), and two floored pixels are at least the floor of their distance
 * apart, so a label no wider than this gap never reaches the next one, also
 * with a fractional character width.
 */
function gapPx(of: RulerStep, sampleRate: number, samplesPerPixel: number): number {
  return Math.floor(Math.floor((of.num * sampleRate) / of.den) / samplesPerPixel);
}

/**
 * The type and drawn label of tick `k` of the minorMinor step. A major label is
 * drawn on every `stride`-th major counted from time 0, `stride` the smallest
 * power of two of major gaps that fits it; a minor label when its own text and
 * the text of the tick one minor step before each fit one minor gap.
 */
function tickClassifier(
  steps: TimeRulerSteps,
  sampleRate: number,
  samplesPerPixel: number,
  charWidth: number
): (k: number) => { type: TickType; label?: string } {
  const majorEvery = stepsPer(steps.major, steps.minorMinor);
  const minorEvery = stepsPer(steps.minor, steps.minorMinor);
  const majorGapPx = gapPx(steps.major, sampleRate, samplesPerPixel);
  const minorGapPx = gapPx(steps.minor, sampleRate, samplesPerPixel);
  const { num, den } = steps.minorMinor;
  const textOf = (k: number) => formatRulerTime((k * num) / den, steps.digits);
  const fitsMinorGap = (text: string) => estimateLabelWidth(text, charWidth) <= minorGapPx;

  return (k) => {
    if (k % majorEvery === 0) {
      const text = textOf(k);
      const stride = labelStride(majorGapPx, estimateLabelWidth(text, charWidth));
      return stride > 0 && (k / majorEvery) % stride === 0
        ? { type: 'major', label: text }
        : { type: 'major' };
    }
    if (k % minorEvery === 0) {
      const text = textOf(k);
      return fitsMinorGap(text) && fitsMinorGap(textOf(k - minorEvery))
        ? { type: 'minor', label: text }
        : { type: 'minor' };
    }
    return { type: 'minorMinor' };
  };
}

/** The lines of a step on an uneven axis: line `k` is tick `k`, and a major one is what a bar line is to beats. */
export function timeLinesOf(steps: TimeRulerSteps, axis: SecondsAxis): BeatLines {
  const { num, den } = steps.minorMinor;
  return {
    axis: {
      pixelAt: (k) => axis.pixelAtSeconds((k * num) / den),
      tickAt: (pixel) => (axis.secondsAtPixel(pixel) * den) / num,
    },
    start: 0,
    stepTicks: 1,
    linesPerBar: stepsPer(steps.major, steps.minorMinor),
  };
}

/** The ticks of an uneven axis: the lines that have room, and the labels that have. */
function unevenTicks(
  steps: TimeRulerSteps,
  axis: SecondsAxis,
  { start, end, sampleRate, charWidth, samplesPerPixel }: UnevenRange
): TimeTick[] {
  const lines = timeLinesOf(steps, axis);
  const { pixelAt, tickAt } = lines.axis;
  const majorEvery = lines.linesPerBar;
  const minorEvery = stepsPer(steps.minor, steps.minorMinor);
  const { num, den } = steps.minorMinor;
  const classify = tickClassifier(steps, sampleRate, samplesPerPixel, charWidth);
  const widthOf = (k: number) =>
    estimateLabelWidth(formatRulerTime((k * num) / den, steps.digits), charWidth);
  /** Whether the text of a minor step fits up to the next one. */
  const fits = (k: number) => widthOf(k) <= pixelAt(k + minorEvery) - pixelAt(k);
  const hasLabelRoom = (k: number, type: TickType): boolean => {
    if (type !== 'major') return fits(k) && fits(k - minorEvery);
    const width = Math.max(MIN_TICK_GAP_PX, widthOf(k));
    const majorGapPx = gapPx(steps.major, sampleRate, samplesPerPixel);
    const spacing = majorEvery * labelStride(majorGapPx, width);
    return hasRoom(lines.axis, 0, spacing, k / spacing, width);
  };
  const first = Math.max(0, Math.floor(tickAt(start - 1)));
  const ticks: TimeTick[] = [];
  for (const k of drawnLines(lines, first, Math.ceil(tickAt(end + 1)))) {
    // From its sample, as a clip that starts there is.
    const pixel = Math.round(
      axis.pixelAtSeconds(rulerTickSample(k, steps.minorMinor, sampleRate) / sampleRate)
    );
    if (!(start <= pixel && pixel < end)) continue;
    const { type, label } = classify(k);
    const isLabelled = label !== undefined && hasLabelRoom(k, type);
    ticks.push({ pixel, seconds: (k * num) / den, type, ...(isLabelled ? { label } : {}) });
  }
  return ticks;
}

interface UnevenRange {
  /** Inclusive, in pixels. */
  start: number;
  /** Exclusive. */
  end: number;
  sampleRate: number;
  charWidth: number;
  samplesPerPixel: number;
}

/**
 * The ticks in `[max(0, startPixel), min(width, endPixel))`, sorted by pixel.
 * Tick `k` of the minorMinor step `num / den` (one sample or more, see
 * {@link timeRulerSteps}) is at the pixel of its sample:
 * `Math.floor(startSample / samplesPerPixel)`, `startSample` the one
 * `clipTimelineSamples` gives a clip starting at the tick's time, so a clip at
 * that time, or snapped to the tick by `snapSampleToStep`, is drawn on it. Past
 * the clip-time limit the sample is `round(k * num * sampleRate / den)`.
 * `seconds` is the tick's exact time. Labels depend only on the tick and the
 * zoom, never on where the range starts, so per-chunk calls give the same
 * ticks as one call. Empty when the width, the zoom or the rate is not a
 * finite number above 0, or a bound is not a finite number.
 */
export function computeTimeTicks(params: TimeTickParams): TimeTick[] {
  const { samplesPerPixel, sampleRate, width, startPixel, endPixel } = params;
  if (
    !isPositiveFinite(samplesPerPixel) ||
    !isPositiveFinite(sampleRate) ||
    !isPositiveFinite(width) ||
    !Number.isFinite(startPixel) ||
    !Number.isFinite(endPixel)
  ) {
    return [];
  }
  const steps = timeRulerSteps(sampleRate / samplesPerPixel, sampleRate);
  if (!steps) return [];
  const start = Math.max(0, startPixel);
  const end = Math.min(width, endPixel);
  if (!(start < end)) return [];

  const charWidth = resolveLabelCharWidth(params.labelCharWidth);
  if (params.secondsAxis) {
    const range = { start, end, sampleRate, charWidth, samplesPerPixel };
    return unevenTicks(steps, params.secondsAxis, range);
  }

  const { num, den } = steps.minorMinor;
  const tickPx = (num * sampleRate) / (den * samplesPerPixel);
  const classify = tickClassifier(steps, sampleRate, samplesPerPixel, charWidth);

  // One tick of slack on each side of the estimate; the filter below is exact.
  // A tick's sample is within a sample of its exact position and the step is
  // one sample or more, so the slack holds.
  const kFirst = Math.max(0, Math.floor(start / tickPx) - 1);
  const kLast = Math.ceil(end / tickPx) + 1;
  const ticks: TimeTick[] = [];
  let previous = -1;
  // Counted loop: past 2^53, `kFirst + i` can repeat a value, which is skipped.
  for (let i = 0; i <= kLast - kFirst; i++) {
    const k = kFirst + i;
    if (k === previous) continue;
    previous = k;
    const pixel = Math.floor(rulerTickSample(k, steps.minorMinor, sampleRate) / samplesPerPixel);
    if (start <= pixel && pixel < end) {
      ticks.push({ pixel, seconds: (k * num) / den, ...classify(k) });
    }
  }
  return ticks;
}
