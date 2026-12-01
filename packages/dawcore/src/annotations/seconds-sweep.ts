/**
 * The editor's tempo sweep (#983, spec "Edits made by the library", "The sweep's
 * triggers"): the seconds of a tick-based annotation are derived from its ticks by
 * the editor's tempo. Internal.
 */
import type { AnnotationData } from '@waveform-playlist/core';
import { isTickBased } from './boundary-merge';

/** The seconds derived for one annotation, with the ticks they were derived from. */
interface DerivedSeconds {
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
    if (!isTickBased(a)) continue;
    const startTick = a.startTick as number;
    const endTick = a.endTick as number;
    const start = toSeconds(startTick);
    const end = toSeconds(endTick);
    if (!usable(start) || !usable(end)) {
      onUnusable(a.id, usable(start) ? end : start);
      continue;
    }
    if (start !== a.start || end !== a.end) {
      derived.set(a.id, { startTick, endTick, start, end });
    }
  }
  return derived;
}

/**
 * `current` with the seconds `seconds` holds for an id, where `applies` accepts them;
 * `current` itself when nothing differs. Reads nothing but its arguments (a store
 * write's callback reads only `current`).
 */
export function withSeconds<S extends Pick<AnnotationData, 'start' | 'end'>>(
  current: readonly AnnotationData[],
  seconds: ReadonlyMap<string, S>,
  applies: (a: AnnotationData, s: S) => boolean = () => true
): readonly AnnotationData[] {
  const next = current.map((a) => {
    const s = seconds.get(a.id);
    if (!s || !applies(a, s) || (a.start === s.start && a.end === s.end)) return a;
    return { ...a, start: s.start, end: s.end };
  });
  return next.some((a, i) => a !== current[i]) ? next : current;
}

/** The derived seconds, on the annotations whose ticks are still the ones they came from. */
export function withDerivedSeconds(
  current: readonly AnnotationData[],
  derived: ReadonlyMap<string, DerivedSeconds>
): readonly AnnotationData[] {
  return withSeconds(
    current,
    derived,
    (a, d) => a.startTick === d.startTick && a.endTick === d.endTick
  );
}
