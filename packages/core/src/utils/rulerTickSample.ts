/**
 * Where a tick of the time ruler falls in samples, shared by the ruler and the
 * step snap. Internal to core: not exported from the package entry.
 */
import { CLIP_TIME_LIMIT_SECONDS, clipTimelineSamples } from '../clipTime';
import type { RulerStep } from './timeRuler';

/**
 * Whether a ruler step of `num / den` seconds is one sample or more at
 * `sampleRate`, so its ticks fall on distinct whole samples. The time ruler
 * uses no step below that (`timeRulerSteps`), and the snap leaves a position
 * alone for one.
 */
export function stepHasWholeSamples(step: RulerStep, sampleRate: number): boolean {
  return (step.num * sampleRate) / step.den >= 1;
}

/**
 * The sample of tick `k` of a ruler step. Inside the clip-time range (under
 * 2^22 s) it is the `startSample` `clipTimelineSamples` gives a clip starting
 * at the tick's time, `k * num / den`, at every rate, so a clip placed or
 * snapped on a tick is drawn on the tick's pixel. Past that range, where the
 * clip-time grid no longer holds, it is `round(k * num * sampleRate / den)`
 * (ties up), the same sample at the rates that divide the grid: exact while
 * `k * num * sampleRate` is below 2^53, the nearest double past it.
 */
export function rulerTickSample(k: number, step: RulerStep, sampleRate: number): number {
  const seconds = (k * step.num) / step.den;
  if (Math.abs(seconds) < CLIP_TIME_LIMIT_SECONDS) {
    return clipTimelineSamples({ start: seconds, duration: 0 }, sampleRate).startSample;
  }
  return Math.round((k * step.num * sampleRate) / step.den);
}
