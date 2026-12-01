/**
 * The editor's tempo sweep (#983, spec "Edits made by the library", "The sweep's
 * triggers"): the seconds of a tick-based annotation are derived from its ticks by
 * the editor's tempo. Internal.
 */
import type { AnnotationData } from '@waveform-playlist/core';

/** The seconds derived for one annotation, with the ticks they were derived from. */
export interface DerivedSeconds {
  startTick: number;
  endTick: number;
  start: number;
  end: number;
}

/** A value the store accepts as seconds: finite and not negative. */
function usable(seconds: number): boolean {
  return Number.isFinite(seconds) && seconds >= 0;
}

/**
 * The derived seconds of each tick-based annotation of `list` whose seconds differ,
 * by id. An annotation whose conversion gives an unusable value (a callback that
 * returns `NaN`) is left out and reported to `onUnusable` with that value.
 */
export function derivedSeconds(
  list: readonly AnnotationData[],
  toSeconds: (ticks: number) => number,
  onUnusable: (id: string, value: number) => void
): ReadonlyMap<string, DerivedSeconds> {
  const derived = new Map<string, DerivedSeconds>();
  for (const a of list) {
    if (a.startTick == null || a.endTick == null) continue;
    const start = toSeconds(a.startTick);
    const end = toSeconds(a.endTick);
    if (!usable(start) || !usable(end)) {
      onUnusable(a.id, usable(start) ? end : start);
      continue;
    }
    if (start !== a.start || end !== a.end) {
      derived.set(a.id, { startTick: a.startTick, endTick: a.endTick, start, end });
    }
  }
  return derived;
}

/**
 * `current` with the derived seconds of each annotation whose ticks are still the
 * ones they were derived from; `current` itself when nothing differs. Reads nothing
 * but its arguments (a store write's callback, spec "The flush").
 */
export function withDerivedSeconds(
  current: readonly AnnotationData[],
  derived: ReadonlyMap<string, DerivedSeconds>
): readonly AnnotationData[] {
  const next = current.map((a) => {
    const d = derived.get(a.id);
    if (!d || a.startTick !== d.startTick || a.endTick !== d.endTick) return a;
    return a.start === d.start && a.end === d.end ? a : { ...a, start: d.start, end: d.end };
  });
  return next.some((a, i) => a !== current[i]) ? next : current;
}
