import type { ClipSegment } from '@waveform-playlist/core';

export function sameValues(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

/** Less than a thousandth of a sample, and of a pixel: what rounding makes of a clip that moves. */
const SAME = 1e-9;
const SAME_PIXEL = 1e-6;

/** Whether two lists of segments, in seconds, draw the same. */
export function sameSegments(
  a: readonly ClipSegment[] | undefined,
  b: readonly ClipSegment[] | undefined
): boolean {
  if (a === b || !a || !b) return a === b;
  const isSame = (one: ClipSegment, other: ClipSegment) =>
    Math.abs(one.start - other.start) < SAME &&
    Math.abs(one.end - other.end) < SAME &&
    Math.abs(one.pixelStart - other.pixelStart) < SAME_PIXEL &&
    Math.abs(one.pixelEnd - other.pixelEnd) < SAME_PIXEL;
  return a.length === b.length && a.every((segment, i) => isSame(segment, b[i]));
}

/** Lit's `hasChanged` for a property that takes segments: a list made again is no change. */
export const segmentsChanged = (
  value: readonly ClipSegment[] | undefined,
  old: readonly ClipSegment[] | undefined
) => !sameSegments(value, old);
