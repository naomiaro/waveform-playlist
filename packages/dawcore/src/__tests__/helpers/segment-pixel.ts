import type { ClipSegment } from '@waveform-playlist/core';

/** The pixel of a position in a clip that its segments hold. */
export function segmentPixel(segments: readonly ClipSegment[]) {
  return (position: number): number => {
    const segment = segments.find(({ start, end }) => position >= start && position <= end);
    if (!segment) throw new Error(`No segment holds ${position}`);
    const { start, end, pixelStart, pixelEnd } = segment;
    return pixelStart + ((position - start) / (end - start)) * (pixelEnd - pixelStart);
  };
}
