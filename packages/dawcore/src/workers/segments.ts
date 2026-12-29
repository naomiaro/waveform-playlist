import { sameSegments, type ClipSegment } from '@waveform-playlist/core';

export function sameValues(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

/** Lit's `hasChanged` for a property that takes segments: a list made again is no change. */
export const segmentsChanged = (
  value: readonly ClipSegment[] | undefined,
  old: readonly ClipSegment[] | undefined
) => !sameSegments(value, old);
