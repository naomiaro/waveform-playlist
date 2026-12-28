/**
 * The seconds of a beat-based annotation follow its beats (#983, #1099): both
 * editors derive them again when the tempo or the annotations change.
 */
import type { AnnotationData } from '../types/annotations';
import { shownValue } from '../shownValue';
import { applyAnnotationBounds } from './bounds';
import type { AnnotationBoundsChange } from './bounds';
import { isAnnotationTime, isBeatBasedAnnotation } from './listRules';

export interface AnnotationSecondsSweepOptions {
  /**
   * The annotations as they are now. Give every sweep of one list the same
   * function, and sweeps of two lists two: it says whose list it is. Equal
   * arrays do not, since two stores can hold one array.
   */
  annotations: () => readonly AnnotationData[];
  /** One change of them. `fn` reads nothing but `current`. */
  update: (fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]) => void;
  /** The conversion of the tempo there is now, or `null` while there is none. */
  tempo: () => ((beat: number) => number) | null;
  /** Told once for each annotation whose beats give a time it may not have. */
  warn: (message: string) => void;
}

/** The seconds of one annotation, with the beats they come from. */
interface DerivedSeconds extends AnnotationBoundsChange {
  readonly startBeat: number;
  readonly endBeat: number;
}

type Seconds = Pick<AnnotationData, 'start' | 'end'>;

const hasBeatsOf = (a: AnnotationData, d: DerivedSeconds) =>
  a.startBeat === d.startBeat && a.endBeat === d.endBeat;
const hasSecondsOf = (a: Seconds, s: Seconds) => a.start === s.start && a.end === s.end;

/** The writes one sweep may make: past them, somebody answers each with another change. */
const MAX_WRITES = 10;

/** Whose lists are being written by a sweep now: the function that reads each. */
let written: readonly (() => readonly AnnotationData[])[] = [];

/**
 * Makes the sweep of one list of annotations: a function that derives the
 * seconds of every beat-based annotation from its beats and writes the ones
 * that differ, in one change. Call it after every change of the annotations and
 * of the tempo, and when there is a tempo for the first time.
 *
 * It writes nothing when nothing differs. An annotation whose beats give a time
 * it may not have (`isAnnotationTime`) keeps its seconds, with one warning, and
 * the others get theirs.
 *
 * A sweep looks again after its write, since the write can bring other beats or
 * another tempo. What the list's owner stores in place of the seconds it was
 * given (the `beforeChange` of an app that rounds, or that locks an annotation)
 * stands until the next sweep, which asks again: nothing is remembered between
 * sweeps. A sweep asked for while one writes is left to that one, which then
 * looks at everything again. Changes that answer every write end after
 * `MAX_WRITES`, with one warning.
 *
 * Several sweeps may follow one list (two players that share a store), each
 * made with the same `annotations` function. One that
 * is asked by the write of another leaves the list to that one, so a change
 * costs at most one round of writes for each, one after the other. At different
 * tempos the last one asked decides: one list cannot hold the seconds of both.
 */
export function createAnnotationSecondsSweep({
  annotations,
  update,
  tempo,
  warn,
}: AnnotationSecondsSweepOptions): () => void {
  let warned: ReadonlySet<string> = new Set();
  let hasWarnedOfWrites = false;
  let isRunning = false;
  /** The sweeps asked for during the write in progress: one by its own change. */
  let askedMeanwhile = 0;

  const warnOnce = (id: string, value: unknown) => {
    if (warned.has(id)) return;
    warned = new Set([...warned, id]);
    warn(
      `annotation "${id}": beat-to-seconds gave ${shownValue(value)} — seconds left as they are`
    );
  };

  /** The seconds of every beat-based annotation, those it has already included. */
  const derive = (list: readonly AnnotationData[], toSeconds: (beat: number) => number) =>
    list.flatMap((a): DerivedSeconds[] => {
      if (!isBeatBasedAnnotation(a)) return [];
      const { id, startBeat, endBeat } = a as AnnotationData & DerivedSeconds;
      const [start, end] = [toSeconds(startBeat), toSeconds(endBeat)];
      if (!isAnnotationTime(start) || !isAnnotationTime(end)) {
        warnOnce(id, isAnnotationTime(start) ? end : start);
        return [];
      }
      return [{ id, startBeat, endBeat, start, end }];
    });

  /** By the time of the write the beats can be other ones: those are for the next look. */
  const write = (wrong: readonly DerivedSeconds[]) =>
    update((current) => {
      const now = new Map(current.map((a) => [a.id, a]));
      return applyAnnotationBounds(
        current,
        wrong.filter((d) => {
          const a = now.get(d.id);
          return a !== undefined && hasBeatsOf(a, d);
        })
      );
    });

  const run = () => {
    // The seconds the owner has answered for in this sweep, by id.
    let answered: ReadonlyMap<string, Seconds> = new Map();
    for (let writes = 0; ; writes++) {
      const toSeconds = tempo();
      if (toSeconds === null) return;
      const before = annotations();
      const held = new Map(before.map((a) => [a.id, a as Seconds]));
      const derived = derive(before, toSeconds);
      const isRight = (d: DerivedSeconds, seconds: Seconds | undefined) =>
        seconds !== undefined && hasSecondsOf(seconds, d);
      const wrong = derived.filter(
        (d) => !isRight(d, held.get(d.id)) && !isRight(d, answered.get(d.id))
      );
      if (wrong.length === 0) return;
      if (writes === MAX_WRITES) {
        if (!hasWarnedOfWrites) {
          hasWarnedOfWrites = true;
          warn(
            `annotation seconds written ${MAX_WRITES} times in a row, each followed by another change of the annotations or the tempo — left as they are`
          );
        }
        return;
      }
      askedMeanwhile = 0;
      const outer = written;
      written = [...outer, annotations];
      try {
        write(wrong);
      } finally {
        written = outer;
      }
      // Edited by others since: what the owner answered may no longer be its answer.
      answered = askedMeanwhile > 1 ? new Map() : new Map(derived.map((d) => [d.id, d]));
    }
  };

  return () => {
    if (isRunning) {
      askedMeanwhile++;
      return;
    }
    if (written.includes(annotations)) return;
    isRunning = true;
    try {
      run();
    } finally {
      isRunning = false;
    }
  };
}
