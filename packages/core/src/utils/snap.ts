import { PPQN, ticksPerBar, ticksPerBeat } from './beatsAndBars';
import { beatLinesOf, beatRulerSteps } from './beatRuler';
import { drawnLineAfter, drawnLineBefore, isPastEveryView, type TickAxis } from './beatLines';
import { meterSegmentsInRange, type MeterEntry, type SnapTo } from './musicalTicks';
import { gridLinesAround, nearerLine } from './gridSnap';
import { isMusicalSnap, isSnapTo } from './snapValues';
import { timeLinesOf, timeRulerSteps, type RulerStep, type SecondsAxis } from './timeRuler';
import { rulerTickSample, stepHasWholeSamples } from './rulerTickSample';
import { isValidPpqn, isValidTempo } from './tempoMeterRules';
import { isPositiveFinite } from '../positiveFinite';

/**
 * The sample of the ruler tick nearest to `samplePos`, for a ruler step given
 * as a reduced fraction of seconds (`timeRulerSteps(...).minorMinor`, for one).
 * Tick k is at the sample of `k * num / den` seconds, the sample a clip at
 * that time starts at and whose pixel the ruler draws the tick at (beyond the
 * clip-time range, `round(k * num * sampleRate / den)`), so a step that is not
 * a whole number of samples (1/200 s at 44100 Hz is 220.5) does not drift away
 * from the ticks as k grows.
 *
 * Returns `samplePos` unchanged when the step is under one sample (no grid to
 * snap to), or when `sampleRate`, `step.num` or `step.den` is not a finite
 * number above 0. A zero result is `+0`, never `-0`.
 */
export function snapSampleToStep(samplePos: number, step: RulerStep, sampleRate: number): number {
  if (!isPositiveFinite(sampleRate) || !isPositiveFinite(step.num) || !isPositiveFinite(step.den))
    return samplePos;
  if (!stepHasWholeSamples(step, sampleRate)) return samplePos;
  const k = Math.round((samplePos * step.den) / (step.num * sampleRate));
  // `+ 0` turns a negative zero into 0: the result can become a clip start.
  return rulerTickSample(k, step, sampleRate) + 0;
}

/**
 * The sample of the grid line nearest to `samplePos`, on the musical grid of
 * `meterEntries` (the meter parameters `snapTickToGrid` takes: one entry
 * `[{ tick: 0, numerator, denominator }]` for a constant meter), at a constant
 * `bpm`: `snapSample` with `constantTempo`, rounded to a whole sample. The
 * position goes to ticks without rounding, so a position just under a
 * midpoint between two lines goes to the earlier one. `ppqn` defaults to `PPQN`
 * (192). A value that is not
 * musical returns `samplePos`, and so does a `bpm` that `isValidTempo` refuses,
 * a `sampleRate` that is not a finite number above 0, a `ppqn` that `isValidPpqn` refuses, or
 * `meterEntries` that is not an array. A zero result is `+0`, never `-0`.
 */
export function snapSampleToBeats(
  samplePos: number,
  options: {
    snapTo: SnapTo;
    bpm: number;
    sampleRate: number;
    meterEntries: readonly MeterEntry[];
    ppqn?: number;
  }
): number {
  const { snapTo, bpm, sampleRate, meterEntries, ppqn = PPQN } = options;
  if (!isMusicalSnap(snapTo)) return samplePos;
  if (
    !isValidTempo(bpm) ||
    !isPositiveFinite(sampleRate) ||
    !isValidPpqn(ppqn) ||
    !Array.isArray(meterEntries)
  ) {
    return samplePos;
  }
  const tempo: SnapTempo = { ...constantTempo(bpm, [4, 4], ppqn), meterEntries };
  const snapped = snapSample(samplePos, snapTo, {
    scaleMode: 'beats',
    sampleRate,
    samplesPerPixel: 1,
    tempo,
  });
  // `+ 0` turns a negative zero into 0: the result can become a clip start.
  return Math.round(snapped) + 0;
}

/**
 * The tempo a musical snap value converts through: between seconds and ticks,
 * and the meters of the ticks. `songGrid` makes one for a song, `constantTempo`
 * one for a single bpm; `<daw-editor>` snaps beats with `snapTickLine`.
 */
export interface SnapTempo {
  ppqn: number;
  meterEntries: readonly MeterEntry[];
  secondsToTicks(seconds: number): number;
  ticksToSeconds(ticks: number): number;
}

/** What `snapSample` needs to know about the view a position is in. */
export interface SampleSnapGrid {
  /** The ruler drawn: decides what `'smart'` follows. */
  scaleMode: 'temporal' | 'beats';
  sampleRate: number;
  /** The time ruler's zoom, for `'smart'` in time mode. */
  samplesPerPixel: number;
  /** The beats ruler's zoom, for `'smart'` in beats mode. */
  ticksPerPixel?: number;
  /** Where the ticks are drawn when they are not evenly spaced: the nearest line is the nearest there. */
  axis?: TickAxis;
  /** The same for seconds (`timeGrid`), for a time value and `'smart'` in time mode. */
  secondsAxis?: SecondsAxis;
  /** Present when a tempo exists; without it a musical value does not snap. */
  tempo?: SnapTempo;
}

/**
 * A constant tempo: `bpm` at `ppqn` (default `PPQN`, 192), one meter from tick
 * 0. Its conversions are not rounded.
 */
export function constantTempo(
  bpm: number,
  timeSignature: [number, number],
  ppqn: number = PPQN
): SnapTempo {
  const [numerator, denominator] = timeSignature;
  return {
    ppqn,
    meterEntries: [{ tick: 0, numerator, denominator }],
    secondsToTicks: (seconds) => (seconds * bpm * ppqn) / 60,
    ticksToSeconds: (ticks) => (ticks * 60) / (bpm * ppqn),
  };
}

const TIME_STEPS: Partial<Record<SnapTo, RulerStep>> = {
  second: { num: 1, den: 1 },
  decisecond: { num: 1, den: 10 },
  centisecond: { num: 1, den: 100 },
  millisecond: { num: 1, den: 1000 },
};

/** The musical grid of a position in ticks: its meters, resolution and zoom. */
export interface TickSnapGrid {
  meterEntries: readonly MeterEntry[];
  ppqn: number;
  /** The beats ruler's zoom, for `'smart'`. */
  ticksPerPixel: number;
  /** Where the ticks are drawn when they are not evenly spaced: the nearest line is the nearest there. */
  axis?: TickAxis;
}

/**
 * The tick of the beats ruler nearest to `tick`, at the step that ruler draws
 * at `ticksPerPixel` in the meter segment holding `tick` (`beatRulerSteps`).
 * A step within a bar restarts at each bar line; a step of whole bars counts
 * from the segment's first bar, as the ruler draws them. `null` when the
 * ruler draws no step there (or the zoom is not a finite number above 0, or
 * no meter segment holds `tick`).
 */
function snapTickToBeatRuler(tick: number, grid: TickSnapGrid): number | null {
  const { ppqn, ticksPerPixel } = grid;
  if (!isPositiveFinite(ticksPerPixel)) return null;
  const segment = meterSegmentsInRange(grid.meterEntries, tick, tick + 1)[0];
  if (!segment) return null;
  const meter: [number, number] = [segment.meter.numerator, segment.meter.denominator];
  const beatTicks = ticksPerBeat(meter, ppqn);
  const steps = beatRulerSteps(beatTicks / ticksPerPixel, segment.meter.numerator);
  if (!steps) return null;
  if (grid.axis) {
    if (isPastEveryView(grid.axis.pixelAt(tick))) return null;
    const { start, end } = segment;
    const lines = beatLinesOf(
      { start, numerator: meter[0], ticksPerBeat: beatTicks },
      steps,
      grid.axis
    );
    const at = Math.floor((tick - start) / lines.stepTicks);
    const previous = start + drawnLineBefore(lines, at) * lines.stepTicks;
    return nearerLine(tick, [previous, drawnLineAfter(lines, at + 1, end)], grid.axis);
  }
  const step = steps.stepBeats * beatTicks;
  const bar = ticksPerBar(meter, ppqn);
  if (step <= bar) {
    const barStart = segment.start + Math.floor((tick - segment.start) / bar) * bar;
    const previous = barStart + Math.floor((tick - barStart) / step) * step;
    return nearerLine(tick, [previous, Math.min(previous + step, barStart + bar, segment.end)]);
  }
  const previous = segment.start + Math.floor((tick - segment.start) / step) * step;
  return nearerLine(tick, [previous, Math.min(previous + step, segment.end)]);
}

/**
 * Snap a position in ticks: a musical value on the lines of its grid (those of
 * `snapTickToGrid`), to the nearest on `axis` when there is one, `'smart'` on the step the beats ruler draws at `grid.ticksPerPixel`. Any
 * other value (`'off'`, a time value, a value that is not a `SnapTo`), a zoom
 * at which the ruler draws no step or a tick no meter segment holds
 * (`'smart'`), a `ppqn` that `isValidPpqn` refuses, and a meter that gives no
 * grid (a denominator of 0) return `tick` unchanged, never `NaN`. The result
 * is not rounded to a whole tick; a line at zero is `+0`, and a tick left
 * unchanged comes back exactly as given.
 */
export function snapTick(tick: number, snapTo: SnapTo, grid: TickSnapGrid): number {
  return snapTickLine(tick, snapTo, grid) ?? tick;
}

/**
 * The line `snapTick` snaps a tick to, or `null` where there is no grid: a
 * value that does not snap in ticks (`'off'`, a time value, a value that is
 * not a `SnapTo`), a zoom at which the beats ruler draws no step or a tick no
 * meter segment holds (`'smart'`), a `ppqn` that `isValidPpqn` refuses, or a
 * meter that gives no grid (a denominator of 0). A line equal to `tick` is
 * a line, not `null`, so a caller that holds a time can keep it exactly where
 * there is no grid and still convert a line back. A line at zero is `+0`.
 */
export function snapTickLine(tick: number, snapTo: SnapTo, grid: TickSnapGrid): number | null {
  if (!isValidPpqn(grid.ppqn)) return null;
  let snapped: number;
  if (snapTo === 'smart') {
    const line = snapTickToBeatRuler(tick, grid);
    if (line === null) return null;
    snapped = line;
  } else if (isMusicalSnap(snapTo)) {
    const lines = gridLinesAround(tick, snapTo, grid.meterEntries, grid.ppqn);
    if (!lines) return null;
    snapped = nearerLine(tick, lines, grid.axis);
  } else return null;
  return Number.isFinite(snapped) ? snapped + 0 : null;
}

/** To a step of seconds: the nearest in time, and where seconds are not evenly spaced the nearest drawn. */
function snapToTimeStep(sample: number, step: RulerStep, grid: SampleSnapGrid): number {
  const { sampleRate, secondsAxis } = grid;
  const at = (sample / sampleRate) * (step.den / step.num);
  const isEven = !secondsAxis || !stepHasWholeSamples(step, sampleRate);
  if (isEven || !Number.isFinite(at)) return snapSampleToStep(sample, step, sampleRate);
  const previous = Math.floor(at);
  const pixelAt = (k: number) => secondsAxis.pixelAtSeconds((k * step.num) / step.den);
  const axis = { pixelAt, tickAt: secondsAxis.secondsAtPixel };
  return rulerTickSample(nearerLine(at, [previous, previous + 1], axis), step, sampleRate);
}

/**
 * Snap a position in samples with any `SnapTo` value. Time values go to their
 * step through the tick index (`snapSampleToStep`), `'sample'` to the nearest
 * whole sample, `'smart'` in time mode to the time ruler's smallest drawn step.
 * Musical values, and `'smart'` in beats mode, need `grid.tempo` (and
 * `grid.ticksPerPixel` for `'smart'`): the position goes to ticks through the
 * tempo, is snapped by `snapTick`, and comes back, none of it rounded.
 * `'off'`, a value that is not a `SnapTo`, a musical value with no tempo, a
 * tempo or meter that gives no grid (a bpm of 0, `NaN` or `Infinity`, a
 * `ppqn` that `isValidPpqn` refuses, a denominator of 0) and a zoom at which
 * the ruler draws no step return `sample` unchanged, never `NaN`. So does a
 * `sample` that is not finite.
 */
export function snapSample(sample: number, snapTo: SnapTo, grid: SampleSnapGrid): number {
  if (!isSnapTo(snapTo) || snapTo === 'off') return sample;
  const { sampleRate } = grid;
  if (!isPositiveFinite(sampleRate)) return sample;
  const timeStep = TIME_STEPS[snapTo];
  if (timeStep) return snapToTimeStep(sample, timeStep, grid);
  if (snapTo === 'sample') return snapSampleToStep(sample, { num: 1, den: sampleRate }, sampleRate);
  if (snapTo === 'smart' && grid.scaleMode === 'temporal') {
    if (!isPositiveFinite(grid.samplesPerPixel)) return sample;
    const steps = timeRulerSteps(sampleRate / grid.samplesPerPixel, sampleRate);
    if (!steps) return sample;
    const lines = grid.secondsAxis && timeLinesOf(steps, grid.secondsAxis);
    const { num, den } = steps.minorMinor;
    const at = (sample / sampleRate) * (den / num);
    if (!lines || !(at >= 0) || isPastEveryView(lines.axis.pixelAt(at))) {
      return snapSampleToStep(sample, steps.minorMinor, sampleRate);
    }
    const previous = drawnLineBefore(lines, Math.floor(at));
    const next = drawnLineAfter(lines, Math.floor(at) + 1, Infinity);
    const line = nearerLine(at, [previous, next], lines.axis);
    return rulerTickSample(line, steps.minorMinor, sampleRate);
  }
  const { tempo } = grid;
  if (!tempo || !Number.isFinite(sample)) return sample;
  const tick = tempo.secondsToTicks(sample / sampleRate);
  const snapped = snapTickLine(tick, snapTo, {
    meterEntries: tempo.meterEntries,
    ppqn: tempo.ppqn,
    ticksPerPixel: grid.ticksPerPixel ?? NaN,
    axis: grid.axis,
  });
  // No grid: the position itself, not a round trip through ticks (an ulp off,
  // or a whole tick off under a tempo that rounds).
  if (snapped === null) return sample;
  const result = tempo.ticksToSeconds(snapped) * sampleRate;
  // An unusable tempo (a bpm of 0, NaN or Infinity) has no grid: no snap.
  return Number.isFinite(result) ? result + 0 : sample;
}
