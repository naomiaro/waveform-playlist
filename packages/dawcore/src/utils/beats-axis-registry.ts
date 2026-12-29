/**
 * Where `@dawcore/components/beats-axis` leaves even bars for the editors. This
 * file names core's `beatsAxis` nowhere: a page that does not import that entry has
 * none of its code.
 */
import type { TimelineAxisKind } from '@waveform-playlist/core';

let registered: TimelineAxisKind | null = null;
const waiting = new Set<() => void>();

/** Even bars, or null until they are imported. */
export const registeredBeatsAxis = (): TimelineAxisKind | null => registered;

/** For the entry `beats-axis`. The editors that wait for it are drawn again. */
export function registerBeatsAxis(kind: TimelineAxisKind): void {
  if (registered) return;
  registered = kind;
  const told = [...waiting];
  waiting.clear();
  told.forEach((tell) => tell());
}

/** Calls once, when even bars are registered. The function returned stops waiting. */
export function whenBeatsAxis(tell: () => void): () => void {
  waiting.add(tell);
  return () => void waiting.delete(tell);
}
