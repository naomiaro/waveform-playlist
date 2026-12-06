import type { RulerStep } from '@waveform-playlist/core';

/**
 * The samples in one ruler step at `sampleRate`, or `null` when the step is
 * less than one sample (a zoom below one sample per pixel: no grid to snap to).
 * The value is only a size: positions are snapped with `snapToRulerStep`, which
 * does not multiply a rounded size.
 */
export function rulerStepSamples(step: RulerStep, sampleRate: number): number | null {
  const samples = (step.num * sampleRate) / step.den;
  return samples >= 1 ? samples : null;
}

/**
 * The sample of the ruler tick nearest to `samplePos`. Tick k is at
 * `round(k * num * sampleRate / den)`, the pixel rule the ruler draws it by, so
 * a step that is not a whole number of samples (1/200 s at 44100 Hz is 220.5)
 * does not drift away from the ticks as k grows.
 */
export function snapToRulerStep(samplePos: number, step: RulerStep, sampleRate: number): number {
  const k = Math.round((samplePos * step.den) / (step.num * sampleRate));
  return Math.round((k * step.num * sampleRate) / step.den);
}
