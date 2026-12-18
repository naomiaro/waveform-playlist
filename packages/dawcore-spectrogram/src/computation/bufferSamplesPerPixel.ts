/**
 * The zoom in samples of a clip's audio: a view's `samplesPerPixel` counts
 * samples at the view's rate (the AudioContext's), and a buffer can be at
 * another (#1263). Without one of the rates it is `samplesPerPixel`.
 *
 * The range an FFT covers and the worker's pixel-to-frame mapping both read
 * it. Not rounded (an FFT is read at any sample), unlike core's
 * `peaksScaleAtZoom`, and it imports nothing: the worker is a file of its own,
 * which a runtime import of core would stop from loading without a bundler.
 */
export function bufferSamplesPerPixel(
  samplesPerPixel: number,
  bufferSampleRate: number | undefined,
  contextSampleRate: number | undefined
): number {
  return bufferSampleRate && contextSampleRate
    ? samplesPerPixel * (bufferSampleRate / contextSampleRate)
    : samplesPerPixel;
}
