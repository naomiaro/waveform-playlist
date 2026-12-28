/**
 * The rules a list of annotations follows (#960), shared by the annotation
 * store and by dawcore's `<daw-annotation-track>`:
 *
 * - every time in range: `start` and `end` from 0 to less than
 *   `CLIP_TIME_LIMIT_SECONDS` on the clip-time grid, as a clip's times are
 *   (`isAnnotationTime`), and a beat that is given a place in a song (#1141);
 * - all beat-based or all seconds-based, never mixed. An annotation is
 *   beat-based when it has both `startBeat` and `endBeat`; one beat alone is
 *   seconds-based;
 * - no annotation ends before it starts (a start equal to its end is allowed);
 * - no two overlap (touching is allowed).
 *
 * Apart from the range, a beat-based list is judged on the grid of its beats (`beatUnits`): its seconds
 * are a cache an editor derives from them (they are still held to the range,
 * as a clip's seconds are). A seconds-based list is judged on the clip-time grid, so
 * annotations an app laid end to end in decimal seconds touch.
 */
import type { AnnotationData } from '../types/annotations';
import { beatProblem, beatUnits } from '../beatTime';
import { CLIP_TIME_LIMIT_SECONDS, CLIP_TIME_LIMIT_UNITS, clipTimeUnits } from '../clipTime';

type Edges = Pick<AnnotationData, 'start' | 'end' | 'startBeat' | 'endBeat'>;

/**
 * Beat-based iff both beats are set: its beats are authoritative, its seconds
 * a cache. `null` is unset (an element's declared beat).
 */
export function isBeatBasedAnnotation(a: {
  startBeat?: number | null;
  endBeat?: number | null;
}): boolean {
  return a.startBeat != null && a.endBeat != null;
}

/**
 * The time order of a list: by start, and among annotations that start
 * together by their end, so a zero-length annotation comes before the one
 * that starts where it is. Compared in the unit the rules judge in (the grid
 * of its beats for a beat-based annotation, that of clip times otherwise), so starts that
 * touch on the grid are a tie however their doubles differ. The boundary math
 * takes an annotation's neighbours from its place in the list, so the one
 * with a length must be last of those that start together: its end's
 * neighbour is then the next annotation, not a zero-length one at its start.
 * Equal ones keep their order when used with a stable sort.
 */
export function compareAnnotationOrder(a: Edges, b: Edges): number {
  const [aStart, aEnd] = judgedEdges(a);
  const [bStart, bEnd] = judgedEdges(b);
  return aStart - bStart || aEnd - bEnd;
}

/** Both edges in the unit the annotation is judged in: of the beat grid, or of the clip-time grid. */
function judgedEdges(a: Edges): readonly [number, number] {
  if (isBeatBasedAnnotation(a)) {
    return [beatUnits(a.startBeat as number), beatUnits(a.endBeat as number)];
  }
  return [clipTimeUnits(a.start), clipTimeUnits(a.end)];
}

/**
 * True for a time an annotation may have: a finite number of seconds from 0
 * to less than `CLIP_TIME_LIMIT_SECONDS`, judged on the clip-time grid as a
 * clip's times are (a hair below the limit that rounds to it is refused).
 * A `boolean`, not a type guard: it is false for numbers too, and a guard
 * would narrow a `number` to `never` where it is false.
 */
export function isAnnotationTime(seconds: unknown): boolean {
  return (
    typeof seconds === 'number' &&
    Number.isFinite(seconds) &&
    seconds >= 0 &&
    clipTimeUnits(seconds) < CLIP_TIME_LIMIT_UNITS
  );
}

/** Which time of an annotation is out of range. */
export type AnnotationTimeField = 'start' | 'end' | 'startBeat' | 'endBeat';

/** A finite number of seconds that `isAnnotationTime` refuses. */
function secondsOutOfRange(value: unknown): boolean {
  return Number.isFinite(value) && !isAnnotationTime(value);
}

/** A finite beat that is no place in a song. */
function beatOutOfRange(value: unknown): boolean {
  return Number.isFinite(value) && beatProblem(value) !== null;
}

/**
 * The first time of `a` out of range: seconds by `isAnnotationTime`, a given
 * beat by `beatProblem`. A value that is not a finite number (`NaN`, an infinity, a
 * string) is not judged here: the store's shape check refuses it with its own
 * `TypeError`, and this rule leaves it to its caller's shape check (an older
 * rule, such as `endsBeforeStart`, may still report it).
 */
function outOfRange(a: Edges): AnnotationTimeField | null {
  if (secondsOutOfRange(a.start)) return 'start';
  if (secondsOutOfRange(a.end)) return 'end';
  if (beatOutOfRange(a.startBeat)) return 'startBeat';
  if (beatOutOfRange(a.endBeat)) return 'endBeat';
  return null;
}

function endsBeforeStart(a: Edges): boolean {
  const [start, end] = judgedEdges(a);
  return end < start;
}

/** Two annotations of one kind overlap when each starts before the other ends. */
function overlap(a: Edges, b: Edges): boolean {
  const [aStart, aEnd] = judgedEdges(a);
  const [bStart, bEnd] = judgedEdges(b);
  return aStart < bEnd && bStart < aEnd;
}

/** The first rule an annotation breaks, with the annotation it breaks it against. */
export type AnnotationProblem =
  | { rule: 'outOfRange'; annotation: AnnotationData; field: AnnotationTimeField }
  | { rule: 'endsBeforeStart'; annotation: AnnotationData }
  | { rule: 'mixed'; annotation: AnnotationData; other: AnnotationData }
  | { rule: 'overlap'; annotation: AnnotationData; other: AnnotationData };

/**
 * The rule `candidate` would break if added to `held` (a list that follows
 * the rules), or null. A time out of range is reported first, before
 * `endsBeforeStart` and `mixed`, and mixed before an overlap: annotations of two kinds are not compared.
 */
export function annotationEntryProblem(
  held: readonly AnnotationData[],
  candidate: AnnotationData
): AnnotationProblem | null {
  const field = outOfRange(candidate);
  if (field) return { rule: 'outOfRange', annotation: candidate, field };
  if (endsBeforeStart(candidate)) return { rule: 'endsBeforeStart', annotation: candidate };
  const first = held[0];
  if (first && isBeatBasedAnnotation(first) !== isBeatBasedAnnotation(candidate)) {
    return { rule: 'mixed', annotation: candidate, other: first };
  }
  const other = held.find((a) => overlap(a, candidate));
  return other ? { rule: 'overlap', annotation: candidate, other } : null;
}

/**
 * The first rule `list` breaks, or null. `list` must be ordered by
 * `compareAnnotationOrder` (by start is enough). One pass: each annotation
 * is compared with the one that ends latest before it, which it overlaps
 * whenever it overlaps any earlier one.
 */
export function annotationListProblem(list: readonly AnnotationData[]): AnnotationProblem | null {
  let latest: AnnotationData | undefined;
  const first = list[0];
  for (const annotation of list) {
    const field = outOfRange(annotation);
    if (field) return { rule: 'outOfRange', annotation, field };
    if (endsBeforeStart(annotation)) return { rule: 'endsBeforeStart', annotation };
    if (isBeatBasedAnnotation(first) !== isBeatBasedAnnotation(annotation)) {
      return { rule: 'mixed', annotation, other: first };
    }
    if (latest && overlap(latest, annotation)) {
      return { rule: 'overlap', annotation, other: latest };
    }
    if (!latest || judgedEdges(annotation)[1] > judgedEdges(latest)[1]) latest = annotation;
  }
  return null;
}

function span(a: AnnotationData): string {
  return isBeatBasedAnnotation(a)
    ? `beats ${String(a.startBeat)}–${String(a.endBeat)}`
    : `${String(a.start)}–${String(a.end)}`;
}

/** The sentence for a problem: which annotations, their times, and the rule. */
export function annotationProblemMessage(problem: AnnotationProblem): string {
  const { annotation } = problem;
  if (problem.rule === 'outOfRange') return outOfRangeMessage(annotation, problem.field);
  if (problem.rule === 'endsBeforeStart') {
    return `annotation "${annotation.id}" ends before it starts (${span(annotation)}).`;
  }
  const { other } = problem;
  if (problem.rule === 'mixed') {
    const kind = (a: AnnotationData) => (isBeatBasedAnnotation(a) ? 'beat-based' : 'seconds-based');
    return (
      `annotation "${annotation.id}" is ${kind(annotation)} and "${other.id}" is ${kind(other)}; ` +
      'the annotations of a list are all beat-based (startBeat and endBeat) or all seconds-based.'
    );
  }
  return (
    `annotations "${other.id}" (${span(other)}) and "${annotation.id}" (${span(annotation)}) ` +
    'overlap; annotations may touch but not overlap.'
  );
}

const FIELD_NAMES: Record<AnnotationTimeField, string> = {
  start: 'a start',
  end: 'an end',
  startBeat: 'a startBeat',
  endBeat: 'an endBeat',
};

function outOfRangeMessage(annotation: AnnotationData, field: AnnotationTimeField): string {
  const value = annotation[field] as number;
  const named = `annotation "${annotation.id}" has ${FIELD_NAMES[field]} of ${String(value)}`;
  if (field === 'startBeat' || field === 'endBeat') {
    return `${named}; beats must be 0 or more and less than 2^32.`;
  }
  const onTheGrid =
    value < CLIP_TIME_LIMIT_SECONDS && value >= 0
      ? `, which is ${CLIP_TIME_LIMIT_SECONDS} on the clip-time grid`
      : '';
  return (
    `${named}${onTheGrid}; an annotation's times must be from 0 to less than ` +
    `${CLIP_TIME_LIMIT_SECONDS} seconds (2^22, about 48 days).`
  );
}

const TIME_FIELDS = ['start', 'end', 'startBeat', 'endBeat'] as const;

/**
 * The id of an annotation whose times (`start`, `end`, `startBeat`,
 * `endBeat`) differ between `current` and `next` while it is beat-based in
 * either, or null. Matched by id; an annotation added or removed is not a
 * change of times. React's annotation list refuses an action button that makes
 * such a change while there is no tempo to keep beats and seconds together.
 */
export function changedBeatBasedAnnotation(
  current: readonly AnnotationData[],
  next: readonly AnnotationData[]
): string | null {
  if (next === current) return null;
  const before = new Map(current.map((a) => [a.id, a]));
  for (const a of next) {
    const was = before.get(a.id);
    if (!was || (!isBeatBasedAnnotation(was) && !isBeatBasedAnnotation(a))) continue;
    if (TIME_FIELDS.some((key) => was[key] !== a[key])) return a.id;
  }
  return null;
}

/**
 * The id of a beat-based annotation whose seconds (`start`, `end`) differ
 * between `current` and `next` while its beats do not, or null. Where there is
 * a tempo its seconds follow its beats, so such a change would not last: an
 * editor refuses it and names the beats. Matched by id; an annotation that is
 * added, removed or changes between beats and seconds is not such a change.
 */
export function changedDerivedSeconds(
  current: readonly AnnotationData[],
  next: readonly AnnotationData[]
): string | null {
  if (next === current) return null;
  const before = new Map(current.map((a) => [a.id, a]));
  const changed = next.find((a) => {
    const was = before.get(a.id);
    if (!was || !isBeatBasedAnnotation(was)) return false;
    const isAtItsBeats = was.startBeat === a.startBeat && was.endBeat === a.endBeat;
    return isAtItsBeats && (was.start !== a.start || was.end !== a.end);
  });
  return changed?.id ?? null;
}
