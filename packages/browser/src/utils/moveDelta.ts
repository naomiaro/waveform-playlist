import { secondsMoved, type TimelineAxis } from '@waveform-playlist/core';

/** How far from a whole sample a transform may be and still count as that sample. */
const WHOLE_SAMPLE_TOLERANCE = 1e-6;

/**
 * The time a dropped clip moves by, from the drag's transform in pixels:
 * whole samples of the view, as seconds.
 *
 * A pointer moves whole pixels, which are whole samples. A modifier that
 * held the clip at a neighbour or a snap point returns `samples /
 * samplesPerPixel`, and that times `samplesPerPixel` is a hair under or over
 * the sample it meant: a floor there leaves the clip one sample short. So a
 * transform within a millionth of a sample is that sample. Any other
 * transform is between two samples (a neighbour that is not on a sample of
 * the view, a pointer on a fraction of a pixel) and moves by the whole
 * sample past it, away from where the drag began: the arrangement's move
 * stops the clip at a neighbour, so a clip held at one touches it.
 *
 * On even bars a pixel is no number of samples, and the clip goes where it was let go,
 * from its `start` in seconds.
 */
export function moveDeltaSeconds(transformX: number, axis: TimelineAxis, start: number): number {
  if (axis.timebase !== 'seconds') return secondsMoved(axis, start, transformX);
  const { samplesPerPixel, sampleRate } = axis;
  const samples = transformX * samplesPerPixel;
  const nearest = Math.round(samples);
  if (Math.abs(samples - nearest) <= WHOLE_SAMPLE_TOLERANCE) return nearest / sampleRate;
  return (samples < 0 ? Math.floor(samples) : Math.ceil(samples)) / sampleRate;
}
