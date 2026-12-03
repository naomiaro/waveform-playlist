/** How far from a whole sample a transform may be and still count as that sample. */
const WHOLE_SAMPLE_TOLERANCE = 1e-6;

/**
 * The time a dropped clip moves by, from the drag's transform in pixels.
 *
 * A pointer moves whole pixels, which are whole samples of the view. A
 * modifier that held the clip at a neighbour (or at a snap point) returns
 * `time / secondsPerPixel`, and that times `samplesPerPixel` is a hair off
 * the sample it meant: a floor there leaves the clip one sample short. So a
 * transform within a millionth of a sample is that sample, and any other
 * transform (a neighbour that is not on a sample of the view) is passed as
 * its own time, which the arrangement's move puts on the clip-time grid.
 */
export function moveDeltaSeconds(
  transformX: number,
  samplesPerPixel: number,
  sampleRate: number
): number {
  const samples = transformX * samplesPerPixel;
  const whole = Math.round(samples);
  return (Math.abs(samples - whole) <= WHOLE_SAMPLE_TOLERANCE ? whole : samples) / sampleRate;
}
