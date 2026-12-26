import { segmentPosition, type ClipSegment } from '@waveform-playlist/core';

/**
 * The sample of the audio file at a pixel of a clip drawn in `segments`, which
 * count in seconds from the clip's start. Not rounded: an FFT is read at any
 * sample. The range an FFT covers and the columns it is drawn in both read it.
 */
export function segmentSampleAt(
  segments: readonly ClipSegment[],
  { offsetSamples, sampleRate }: { offsetSamples: number; sampleRate: number }
): (pixel: number) => number {
  const secondsAt = segmentPosition(segments);
  return (pixel) => offsetSamples + secondsAt(pixel) * sampleRate;
}
