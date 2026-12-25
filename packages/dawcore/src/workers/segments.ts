/** A clip under a changing tempo: stretches of it, each drawn at a zoom of its own. */

import type { WaveformSegment } from '../elements/daw-waveform';

/**
 * Where in the peaks each pixel starts. The segments follow on from each other; a
 * pixel outside them is at their end. Made for pixels asked in order.
 */
export function segmentPosition(segments: readonly WaveformSegment[]): (x: number) => number {
  let at = 0;
  return (x) => {
    if (segments.length === 0) return 0;
    while (at > 0 && x < segments[at].pixelStart) at--;
    while (at < segments.length - 1 && x >= segments[at].pixelEnd) at++;
    const { pixelStart, pixelEnd, peakStart, peakEnd } = segments[at];
    const share = (x - pixelStart) / (pixelEnd - pixelStart);
    return peakStart + Math.max(0, Math.min(1, share || 0)) * (peakEnd - peakStart);
  };
}

export function sameValues(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

export function sameSegments(
  a: readonly WaveformSegment[],
  b: readonly WaveformSegment[]
): boolean {
  return (
    a.length === b.length &&
    a.every(
      (segment, i) =>
        segment.peakStart === b[i].peakStart &&
        segment.peakEnd === b[i].peakEnd &&
        segment.pixelStart === b[i].pixelStart &&
        segment.pixelEnd === b[i].pixelEnd
    )
  );
}
