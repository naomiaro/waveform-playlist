import type { AnnotationData } from '../types/annotations';

/** Edges within this distance (seconds) are considered "linked". */
export const LINK_THRESHOLD = 0.01;

/** Minimum annotation duration (seconds) enforced by boundary edits. */
export const MIN_ANNOTATION_DURATION = 0.1;

/** Link threshold for INTEGER TICK positions — closer than half a tick means equal. */
export const ANNOTATION_LINK_THRESHOLD_TICKS = 0.5;

/** Minimum tick-annotation duration: a 128th note, floored at 1 tick. */
export function annotationMinDurationTicks(ppqn: number): number {
  return Math.max(1, Math.round(ppqn / 32));
}

/** Unit constants for a boundary-math run. Defaults are the seconds-domain values. */
export interface AnnotationBoundaryOptions {
  linkThreshold?: number;
  minDuration?: number;
}

export interface AnnotationBoundaryUpdate {
  annotationIndex: number;
  newTime: number;
  isDraggingStart: boolean;
  annotations: readonly AnnotationData[];
  duration: number;
  linkEndpoints: boolean;
}

/** The two unit constants, resolved from `AnnotationBoundaryOptions`. */
interface BoundaryUnits {
  linkThreshold: number;
  minDuration: number;
}

/**
 * Pure boundary-update logic of an annotation edge drag and of the boundary
 * keys, used by `@waveform-playlist/browser` and by the dawcore annotation
 * elements, and exported for a custom annotation UI. Returns a NEW array;
 * never mutates inputs.
 *
 * With `linkEndpoints`, an edge within the link threshold of its neighbour's
 * edge moves that edge with it, and stops where the neighbour reaches the
 * minimum duration, so the two never overlap; annotations further along are
 * not moved (#748). An edge further from its neighbour stops when it reaches
 * it. Without `linkEndpoints`, an edge dragged into a neighbour sets the
 * neighbour's edge to its own, with no limit (the neighbour can be left with
 * its start after its end); a later start that already overlapped the end
 * before it is moved to that end.
 */
export function updateAnnotationBoundaries(
  params: AnnotationBoundaryUpdate,
  options: AnnotationBoundaryOptions = {}
): AnnotationData[] {
  const units: BoundaryUnits = {
    linkThreshold: options.linkThreshold ?? LINK_THRESHOLD,
    minDuration: options.minDuration ?? MIN_ANNOTATION_DURATION,
  };
  return params.isDraggingStart ? moveStart(params, units) : moveEnd(params, units);
}

/** `value` held between `a` and `b`, in either order. */
function between(value: number, a: number, b: number): number {
  return Math.min(Math.max(a, b), Math.max(Math.min(a, b), value));
}

function moveStart(
  { annotationIndex, newTime, annotations, linkEndpoints }: AnnotationBoundaryUpdate,
  { linkThreshold, minDuration }: BoundaryUnits
): AnnotationData[] {
  const updated = [...annotations];
  const annotation = annotations[annotationIndex];
  const prev = annotationIndex > 0 ? annotations[annotationIndex - 1] : undefined;
  // The timeline's bounds come last: an annotation already shorter than the
  // minimum stays inside them (#748).
  const start = Math.max(0, Math.min(annotation.end - minDuration, newTime));

  if (!prev) {
    updated[annotationIndex] = { ...annotation, start };
  } else if (linkEndpoints && Math.abs(prev.end - annotation.start) < linkThreshold) {
    // Linked edges share one position. Setting the neighbour's edge to the
    // dragged edge (not moving it by the same amount) closes a gap smaller
    // than the threshold instead of carrying it along for the whole drag
    // (#747). The shared edge goes no earlier than the previous annotation's
    // minimum duration allows, or than where it is when that annotation is
    // already shorter (#748). It stays between where the dragged edge was and
    // where it is going (`start`), which an input that already overlaps within
    // the threshold would otherwise break; there `between` wins, and the
    // neighbour's edge can stop up to that overlap short of its limit (below
    // the minimum, or, for a neighbour already shorter, below where it was).
    const limit = Math.min(prev.start + minDuration, prev.end);
    const shared = between(Math.max(start, limit), annotation.start, start);
    updated[annotationIndex - 1] = { ...prev, end: shared };
    updated[annotationIndex] = { ...annotation, start: shared };
  } else if (linkEndpoints) {
    updated[annotationIndex] = { ...annotation, start: Math.max(start, prev.end) };
  } else {
    updated[annotationIndex] = { ...annotation, start };
    if (start < prev.end) updated[annotationIndex - 1] = { ...prev, end: start };
  }
  return updated;
}

function moveEnd(
  { annotationIndex, newTime, annotations, duration, linkEndpoints }: AnnotationBoundaryUpdate,
  { linkThreshold, minDuration }: BoundaryUnits
): AnnotationData[] {
  const updated = [...annotations];
  const annotation = annotations[annotationIndex];
  const next = annotations[annotationIndex + 1] as AnnotationData | undefined;
  // Unlike the start, the minimum comes last: an annotation that starts at or
  // after `duration` keeps its end after its start (start + minimum).
  const end = Math.max(annotation.start + minDuration, Math.min(newTime, duration));

  if (!next) {
    updated[annotationIndex] = { ...annotation, end };
  } else if (linkEndpoints && Math.abs(next.start - annotation.end) < linkThreshold) {
    // As in moveStart: the linked edge takes the dragged edge's position, no
    // later than the next annotation's minimum duration allows, and between
    // where the dragged edge was and where it is going (`end`); where the two
    // disagree, on an input that already overlaps, `between` wins.
    const limit = Math.max(next.end - minDuration, next.start);
    const shared = between(Math.min(end, limit), annotation.end, end);
    updated[annotationIndex] = { ...annotation, end: shared };
    updated[annotationIndex + 1] = { ...next, start: shared };
  } else if (linkEndpoints) {
    updated[annotationIndex] = { ...annotation, end: Math.min(end, next.start) };
  } else {
    updated[annotationIndex] = { ...annotation, end };
    if (end > next.start) return pushStartsForward(updated, annotationIndex, end);
  }
  return updated;
}

/**
 * Unlinked collision: a new list in which the annotation after `index` starts
 * at `end`. Each following start that the end before it passes is moved to
 * that end; only starts change, so on a list that did not overlap this moves
 * nothing past `index + 1`.
 */
function pushStartsForward(
  list: readonly AnnotationData[],
  index: number,
  end: number
): AnnotationData[] {
  const pushed = [...list];
  pushed[index + 1] = { ...list[index + 1], start: end };
  for (let i = index + 1; i < pushed.length - 1; i++) {
    if (!(pushed[i].end > pushed[i + 1].start)) break;
    pushed[i + 1] = { ...pushed[i + 1], start: pushed[i].end };
  }
  return pushed;
}
