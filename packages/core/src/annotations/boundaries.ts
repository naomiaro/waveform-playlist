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
 * Pure boundary-update logic shared by the React annotations package and the
 * dawcore annotation web components. Returns a NEW array; never mutates inputs.
 *
 * With `linkEndpoints`, an edge within the link threshold of its neighbour's
 * edge moves that edge with it, and stops where the neighbour reaches the
 * minimum duration, so the two never overlap; annotations further along are
 * not moved (#748). An edge further from its neighbour stops when it reaches
 * it. Without `linkEndpoints`, an edge dragged into a neighbour pushes the
 * neighbour's edge, and a pushed end pushes the starts that follow.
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
    // already shorter (#748).
    const shared = Math.max(start, Math.min(prev.start + minDuration, prev.end));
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
  const end = Math.min(duration, Math.max(annotation.start + minDuration, newTime));

  if (!next) {
    updated[annotationIndex] = { ...annotation, end };
  } else if (linkEndpoints && Math.abs(next.start - annotation.end) < linkThreshold) {
    // As in moveStart: the linked edge takes the dragged edge's position, no
    // later than the next annotation's minimum duration allows.
    const shared = Math.min(end, Math.max(next.end - minDuration, next.start));
    updated[annotationIndex] = { ...annotation, end: shared };
    updated[annotationIndex + 1] = { ...next, start: shared };
  } else if (linkEndpoints) {
    updated[annotationIndex] = { ...annotation, end: Math.min(end, next.start) };
  } else {
    updated[annotationIndex] = { ...annotation, end };
    if (end > next.start) pushStartsForward(updated, annotationIndex, end);
  }
  return updated;
}

/**
 * Unlinked collision: the annotation after `index` starts at `end`, and each
 * following start that the previous end now passes is pushed to it. Writes
 * into `updated`, the caller's fresh copy.
 */
function pushStartsForward(updated: AnnotationData[], index: number, end: number): void {
  updated[index + 1] = { ...updated[index + 1], start: end };
  for (let i = index + 1; i < updated.length - 1; i++) {
    const current = updated[i];
    const following = updated[i + 1];
    if (!(current.end > following.start)) break;
    updated[i + 1] = { ...following, start: current.end };
  }
}
