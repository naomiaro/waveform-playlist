/**
 * Clip times are seconds, and they are compared on one grid.
 *
 * A clip holds no sample count and no sample rate: its `start` is a place on
 * the timeline and its `offset` and `duration` are places in its audio, all
 * in seconds, which mean the same on every machine. Doubles in seconds
 * cannot be compared exactly (`0.1 + 0.2 !== 0.3`), so every comparison of
 * clip times is made in units of this grid, and a clip's end is the units of
 * its start plus the units of its duration, never the units of their sum.
 *
 * The grid is 282,240,000 units per second (2^10 · 3^2 · 5^4 · 7^2): every
 * common sample rate divides it, so a time that is a whole sample at such a
 * rate is a whole unit, and it comes back as the same sample. It is exact up
 * to 2^53 units, about 8,865 hours.
 */

/** Units of the clip-time grid in one second. */
export const CLIP_TIME_UNITS_PER_SECOND = 282_240_000;

/** The shortest a clip may become through a trim or a split, in seconds. */
export const MIN_CLIP_DURATION_SECONDS = 0.1;

/** A time in seconds as whole units of the grid. Times less than a unit apart are the same time. */
export function clipTimeUnits(seconds: number): number {
  return Math.round(seconds * CLIP_TIME_UNITS_PER_SECOND);
}

/** Units of the grid as seconds: what an edit stores after computing in units. */
export function clipTimeSeconds(units: number): number {
  return units / CLIP_TIME_UNITS_PER_SECOND;
}

/** Where a clip ends on the timeline, in units. */
export function clipEndUnits(clip: { start: number; duration: number }): number {
  return clipTimeUnits(clip.start) + clipTimeUnits(clip.duration);
}

/** Units as a sample count at `rate`. Dividing by units-per-sample keeps the numbers exact. */
function unitsToSamples(units: number, rate: number): number {
  return Math.round(units / (CLIP_TIME_UNITS_PER_SECOND / rate));
}

/**
 * Where a clip lies on a timeline counted at `rate` (a view's rate, an
 * engine's). Each end is rounded from its own time and the length is their
 * difference, so clips that touch in seconds touch in samples.
 */
export function clipTimelineSamples(
  clip: { start: number; duration: number },
  rate: number
): { startSample: number; durationSamples: number } {
  const startSample = unitsToSamples(clipTimeUnits(clip.start), rate);
  const endSample = unitsToSamples(clipEndUnits(clip), rate);
  return { startSample, durationSamples: endSample - startSample };
}

/**
 * Which samples of its source a clip plays, for a source at `rate` (an
 * `AudioBuffer`'s rate, or the rate of pre-computed peaks). Each end is
 * rounded from its own time.
 */
export function clipSourceSamples(
  clip: { offset: number; duration: number },
  rate: number
): { offsetSamples: number; durationSamples: number } {
  const offsetSamples = unitsToSamples(clipTimeUnits(clip.offset), rate);
  const endSample = unitsToSamples(clipTimeUnits(clip.offset) + clipTimeUnits(clip.duration), rate);
  return { offsetSamples, durationSamples: endSample - offsetSamples };
}
