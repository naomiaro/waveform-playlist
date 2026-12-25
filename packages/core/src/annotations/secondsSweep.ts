/**
 * The seconds of a tick-based annotation follow its ticks (#983, #1099): both
 * editors derive them again when the tempo or the annotations change.
 */
import type { AnnotationData } from '../types/annotations';
import { shownValue } from '../shownValue';
import { applyAnnotationBounds } from './bounds';
import type { AnnotationBoundsChange } from './bounds';
import { isAnnotationTime, isTickBasedAnnotation } from './listRules';

export interface AnnotationSecondsSweepOptions {
  /** The annotations as they are now. */
  annotations: () => readonly AnnotationData[];
  /** One change of them. `fn` reads nothing but `current`. */
  update: (fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]) => void;
  /** The conversion of the tempo there is now, or `null` while there is none. */
  tempo: () => ((ticks: number) => number) | null;
  /** Told once for each annotation whose ticks give a time it may not have. */
  warn: (message: string) => void;
}

/** The seconds of one annotation, with the ticks they come from. */
interface DerivedSeconds extends AnnotationBoundsChange {
  readonly startTick: number;
  readonly endTick: number;
}

/** What the store made of seconds it was given: an app's rule changed them. */
interface Answer {
  readonly asked: DerivedSeconds;
  readonly start: number;
  readonly end: number;
}

type Seconds = Pick<AnnotationData, 'start' | 'end'>;

const hasTicksOf = (a: AnnotationData, d: DerivedSeconds) =>
  a.startTick === d.startTick && a.endTick === d.endTick;
const hasSecondsOf = (a: Seconds, s: Seconds) => a.start === s.start && a.end === s.end;

/** `a` is as the store left it when it was given these seconds: asking again changes nothing. */
function isAnswered(a: AnnotationData, derived: DerivedSeconds, answer: Answer | undefined) {
  return answer !== undefined && hasSecondsOf(answer.asked, derived) && hasSecondsOf(a, answer);
}

/**
 * Makes the sweep of one list of annotations: a function that derives the
 * seconds of every tick-based annotation from its ticks and writes the ones
 * that differ, in one change. Call it after every change of the annotations and
 * of the tempo, and when there is a tempo for the first time.
 *
 * A sweep writes nothing when nothing differs, so the change it makes itself
 * ends there. An annotation whose ticks give a time it may not have
 * (`isAnnotationTime`) keeps its seconds, with one warning, and the others get
 * theirs. A sweep asked for while one writes is left to that one, which looks
 * again. Where the list's owner stores other seconds than it was given (the
 * `beforeChange` of an app that rounds), they stay.
 */
export function createAnnotationSecondsSweep({
  annotations,
  update,
  tempo,
  warn,
}: AnnotationSecondsSweepOptions): () => void {
  let warned: ReadonlySet<string> = new Set();
  let answers: ReadonlyMap<string, Answer> = new Map();
  let isWriting = false;

  const warnOnce = (id: string, value: unknown) => {
    if (warned.has(id)) return;
    warned = new Set([...warned, id]);
    warn(
      `annotation "${id}": tick-to-seconds gave ${shownValue(value)} — seconds left as they are`
    );
  };

  const derive = (list: readonly AnnotationData[], toSeconds: (ticks: number) => number) =>
    list.flatMap((a): DerivedSeconds[] => {
      if (!isTickBasedAnnotation(a)) return [];
      const { id, startTick, endTick } = a as AnnotationData & DerivedSeconds;
      const [start, end] = [toSeconds(startTick), toSeconds(endTick)];
      if (!isAnnotationTime(start) || !isAnnotationTime(end)) {
        warnOnce(id, isAnnotationTime(start) ? end : start);
        return [];
      }
      const derived = { id, startTick, endTick, start, end };
      return hasSecondsOf(a, derived) || isAnswered(a, derived, answers.get(id)) ? [] : [derived];
    });

  /** Writes what differs. Returns whether the annotations are other ones now. */
  const writeOnce = (): boolean => {
    const toSeconds = tempo();
    if (toSeconds === null) return false;
    const before = annotations();
    const derived = derive(before, toSeconds);
    if (derived.length === 0) return false;
    // By the time of the write the ticks can be other ones: those are for the next look.
    update((current) => {
      const now = new Map(current.map((a) => [a.id, a]));
      return applyAnnotationBounds(
        current,
        derived.filter((d) => {
          const a = now.get(d.id);
          return a !== undefined && hasTicksOf(a, d);
        })
      );
    });
    // A write that was refused is asked for again at the next sweep.
    if (annotations() === before) return false;
    const after = new Map(annotations().map((a) => [a.id, a]));
    answers = new Map([
      ...[...answers].filter(([id]) => after.has(id)),
      ...derived.flatMap((asked): [string, Answer][] => {
        const a = after.get(asked.id);
        if (!a || !hasTicksOf(a, asked) || hasSecondsOf(a, asked)) return [];
        return [[asked.id, { asked, start: a.start, end: a.end }]];
      }),
    ]);
    return true;
  };

  return () => {
    if (isWriting) return;
    isWriting = true;
    try {
      while (writeOnce());
    } finally {
      isWriting = false;
    }
  };
}
