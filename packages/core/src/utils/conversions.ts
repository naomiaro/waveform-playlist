export function samplesToSeconds(samples: number, sampleRate: number): number {
  return samples / sampleRate;
}

export function secondsToSamples(seconds: number, sampleRate: number): number {
  return Math.ceil(seconds * sampleRate);
}

export function samplesToPixels(samples: number, samplesPerPixel: number): number {
  return Math.floor(samples / samplesPerPixel);
}

export function pixelsToSamples(pixels: number, samplesPerPixel: number): number {
  return Math.floor(pixels * samplesPerPixel);
}

export function pixelsToSeconds(
  pixels: number,
  samplesPerPixel: number,
  sampleRate: number
): number {
  return (pixels * samplesPerPixel) / sampleRate;
}

export function secondsToPixels(
  seconds: number,
  samplesPerPixel: number,
  sampleRate: number
): number {
  return Math.ceil((seconds * sampleRate) / samplesPerPixel);
}

/**
 * The length in samples of a clip that starts at `startSeconds` and lasts
 * `durationSeconds` (#859): the rounded end minus the rounded start, not the
 * duration rounded by itself. Rounded apart, a clip's end can land one
 * sample past the start of a clip that touches it in seconds (about one
 * boundary in eight), and clips on a track cannot overlap. Every clip built
 * from seconds uses this. A duration that rounds to one sample or more is
 * never 0 samples long: start and end of a clip under two samples can round
 * to one sample, and it is given one, so such a clip can end one sample past
 * a neighbour that touches it in seconds (clips under about 30 µs).
 */
export function durationSamplesFromSeconds(
  startSeconds: number,
  durationSeconds: number,
  sampleRate: number
): number {
  const length =
    Math.round((startSeconds + durationSeconds) * sampleRate) -
    Math.round(startSeconds * sampleRate);
  return length < 1 && Math.round(durationSeconds * sampleRate) >= 1 ? 1 : length;
}
