import { PPQN, samplesToTicks, ticksToSamples } from './beatsAndBars';
import { snapTickToGrid, type MeterEntry, type SnapTo } from './musicalTicks';
import type { RulerStep } from './timeRuler';
import { rulerTickSample, stepHasWholeSamples } from './rulerTickSample';

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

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
  if (!positive(sampleRate) || !positive(step.num) || !positive(step.den)) return samplePos;
  if (!stepHasWholeSamples(step, sampleRate)) return samplePos;
  const k = Math.round((samplePos * step.den) / (step.num * sampleRate));
  // `+ 0` turns a negative zero into 0: the result can become a clip start.
  return rulerTickSample(k, step, sampleRate) + 0;
}

/**
 * The sample of the grid line nearest to `samplePos`, on the musical grid of
 * `meterEntries` (the meter parameters `snapTickToGrid` takes: one entry
 * `[{ tick: 0, numerator, denominator }]` for a constant meter): the position
 * goes to ticks, is snapped within its bar, and goes back to samples.
 * `ppqn` defaults to `PPQN` (192), the PPQN of the React editor's beats mode
 * (its ruler and its built-in snap). `snapTo: 'off'` returns
 * `samplePos`, and so does a `bpm`, `sampleRate` or `ppqn` that is not a finite
 * number above 0, or `meterEntries` that is not an array. A zero result is
 * `+0`, never `-0`.
 */
export function snapSampleToBeats(
  samplePos: number,
  options: {
    snapTo: SnapTo;
    bpm: number;
    sampleRate: number;
    meterEntries: MeterEntry[];
    ppqn?: number;
  }
): number {
  const { snapTo, bpm, sampleRate, meterEntries, ppqn = PPQN } = options;
  if (snapTo === 'off') return samplePos;
  if (!positive(bpm) || !positive(sampleRate) || !positive(ppqn) || !Array.isArray(meterEntries)) {
    return samplePos;
  }
  const ticks = samplesToTicks(samplePos, bpm, sampleRate, ppqn);
  // `+ 0` turns a negative zero into 0: a meter entry at tick -0 can give one.
  return (
    ticksToSamples(snapTickToGrid(ticks, snapTo, meterEntries, ppqn), bpm, sampleRate, ppqn) + 0
  );
}
