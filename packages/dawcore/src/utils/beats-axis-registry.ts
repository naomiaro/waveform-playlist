/**
 * Where `@dawcore/components/beats-axis` leaves even bars for the editors. This
 * file names core's `beatsAxis` nowhere: a page that does not import that entry has
 * none of its code.
 *
 * Kept on the page and not in this module: each entry of the package is built on its own
 * and has a copy of the module. Two versions of the package share the key too: change it
 * when the shape of `Registry` or of an axis does.
 */
import type { TimelineAxisKind } from '@waveform-playlist/core';

interface Registry {
  kind: TimelineAxisKind | null;
  readonly waiting: Set<() => void>;
}

const KEY = Symbol.for('@dawcore/components/beats-axis');

function registry(): Registry {
  const page = globalThis as { [KEY]?: Registry };
  return (page[KEY] ??= { kind: null, waiting: new Set() });
}

/** Even bars, or null until they are imported. */
export const registeredBeatsAxis = (): TimelineAxisKind | null => registry().kind;

/** For the entry `beats-axis`. The editors that wait for it are drawn again. */
export function registerBeatsAxis(kind: TimelineAxisKind): void {
  const held = registry();
  if (held.kind) return;
  held.kind = kind;
  const told = [...held.waiting];
  held.waiting.clear();
  told.forEach((tell) => tell());
}

/** Calls once, when even bars are registered. The function returned stops waiting. */
export function whenBeatsAxis(tell: () => void): () => void {
  const { waiting } = registry();
  waiting.add(tell);
  return () => void waiting.delete(tell);
}
