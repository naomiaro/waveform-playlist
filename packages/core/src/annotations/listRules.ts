/**
 * The rules a list of annotations follows (#960), shared by the annotation
 * store and by dawcore's `<daw-annotation-track>`:
 *
 * - all tick-based or all seconds-based, never mixed. An annotation is
 *   tick-based when it has both `startTick` and `endTick`; one tick alone is
 *   seconds-based;
 * - no annotation ends before it starts (a start equal to its end is allowed);
 * - no two overlap (touching is allowed).
 *
 * A tick-based list is judged on its ticks: its seconds are a cache an editor
 * derives from them. A seconds-based list is judged on the clip-time grid, so
 * annotations an app laid end to end in decimal seconds touch.
 */
import type { AnnotationData } from '../types/annotations';
import { clipTimeUnits } from '../clipTime';

type Edges = Pick<AnnotationData, 'start' | 'end' | 'startTick' | 'endTick'>;

/**
 * Tick-based iff both ticks are set: its ticks are authoritative, its seconds
 * a cache. `null` is unset (an element's declared tick).
 */
export function isTickBasedAnnotation(a: {
  startTick?: number | null;
  endTick?: number | null;
}): boolean {
  return a.startTick != null && a.endTick != null;
}

/**
 * The time order of a list: by start, and among annotations that start
 * together by their end, so a zero-length annotation comes before the one
 * that starts where it is. Compared in the unit the rules judge in (ticks for
 * a tick-based annotation, grid units of seconds otherwise), so starts that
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

/** Both edges in the unit the annotation is judged in: ticks, or grid units of seconds. */
function judgedEdges(a: Edges): readonly [number, number] {
  if (isTickBasedAnnotation(a)) return [a.startTick as number, a.endTick as number];
  return [clipTimeUnits(a.start), clipTimeUnits(a.end)];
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
  | { rule: 'endsBeforeStart'; annotation: AnnotationData }
  | { rule: 'mixed'; annotation: AnnotationData; other: AnnotationData }
  | { rule: 'overlap'; annotation: AnnotationData; other: AnnotationData };

/**
 * The rule `candidate` would break if added to `held` (a list that follows
 * the rules), or null. Mixed is reported before an overlap: annotations of
 * two kinds are not compared.
 */
export function annotationEntryProblem(
  held: readonly AnnotationData[],
  candidate: AnnotationData
): AnnotationProblem | null {
  if (endsBeforeStart(candidate)) return { rule: 'endsBeforeStart', annotation: candidate };
  const first = held[0];
  if (first && isTickBasedAnnotation(first) !== isTickBasedAnnotation(candidate)) {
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
    if (endsBeforeStart(annotation)) return { rule: 'endsBeforeStart', annotation };
    if (isTickBasedAnnotation(first) !== isTickBasedAnnotation(annotation)) {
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
  return isTickBasedAnnotation(a)
    ? `ticks ${String(a.startTick)}–${String(a.endTick)}`
    : `${String(a.start)}–${String(a.end)}`;
}

/** The sentence for a problem: which annotations, their times, and the rule. */
export function annotationProblemMessage(problem: AnnotationProblem): string {
  const { annotation } = problem;
  if (problem.rule === 'endsBeforeStart') {
    return `annotation "${annotation.id}" ends before it starts (${span(annotation)}).`;
  }
  const { other } = problem;
  if (problem.rule === 'mixed') {
    const kind = (a: AnnotationData) => (isTickBasedAnnotation(a) ? 'tick-based' : 'seconds-based');
    return (
      `annotation "${annotation.id}" is ${kind(annotation)} and "${other.id}" is ${kind(other)}; ` +
      'the annotations of a list are all tick-based (startTick and endTick) or all seconds-based.'
    );
  }
  return (
    `annotations "${other.id}" (${span(other)}) and "${annotation.id}" (${span(annotation)}) ` +
    'overlap; annotations may touch but not overlap.'
  );
}

const TIME_FIELDS = ['start', 'end', 'startTick', 'endTick'] as const;

/**
 * The id of an annotation whose times (`start`, `end`, `startTick`,
 * `endTick`) differ between `current` and `next` while it is tick-based in
 * either, or null. Matched by id; an annotation added or removed is not a
 * change of times. An editor that edits seconds only (the React one) refuses
 * such a change: a tick-based annotation's seconds follow its ticks.
 */
export function changedTickBasedAnnotation(
  current: readonly AnnotationData[],
  next: readonly AnnotationData[]
): string | null {
  if (next === current) return null;
  const before = new Map(current.map((a) => [a.id, a]));
  for (const a of next) {
    const was = before.get(a.id);
    if (!was || (!isTickBasedAnnotation(was) && !isTickBasedAnnotation(a))) continue;
    if (TIME_FIELDS.some((key) => was[key] !== a[key])) return a.id;
  }
  return null;
}
