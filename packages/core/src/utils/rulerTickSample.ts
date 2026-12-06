/**
 * Where a tick of the time ruler falls in samples, shared by the ruler and the
 * step snap. Internal to core: not exported from the package entry.
 */
import type { RulerStep } from './timeRuler';

/**
 * Whether a ruler step of `num / den` seconds is one sample or more at
 * `sampleRate`, so its ticks fall on distinct whole samples. Below one sample
 * (only under 1/22 sample per pixel, since a minorMinor step is 22 px or more)
 * there is no whole-sample grid: the snap leaves a position alone and the
 * ruler draws a tick at its exact pixel.
 */
export function stepHasWholeSamples(step: RulerStep, sampleRate: number): boolean {
  return (step.num * sampleRate) / step.den >= 1;
}

/**
 * The whole sample of tick `k` of a ruler step: `round(k * num * sampleRate / den)`,
 * ties rounded up. Below 2^22 s (where a clip can start) this is the
 * `startSample` that `clipTimelineSamples` gives a clip starting at the tick's
 * time, at every common rate, so a clip placed or snapped to a tick is drawn
 * at the tick's pixel. Unlike the clip-time grid it stays exact past that, on
 * a timeline of any length.
 */
export function rulerTickSample(k: number, step: RulerStep, sampleRate: number): number {
  return Math.round((k * step.num * sampleRate) / step.den);
}
