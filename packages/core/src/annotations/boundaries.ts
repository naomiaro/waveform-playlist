import type { AnnotationData } from '../types/annotations';
import { CLIP_TIME_LIMIT_UNITS, clipTimeSeconds } from '../clipTime';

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

/**
 * The latest end an edit gives a seconds-based annotation: the last time on
 * the clip-time grid below `CLIP_TIME_LIMIT_SECONDS`, the limit the annotation
 * store holds every time under (#1141), as a clip edit stops there.
 */
const LATEST_SECONDS_END = clipTimeSeconds(CLIP_TIME_LIMIT_UNITS - 1);

/** Unit constants for a boundary-math run. Defaults are the seconds-domain values. */
export interface AnnotationBoundaryOptions {
  linkThreshold?: number;
  minDuration?: number;
  /**
   * The latest an end may be in this run's unit, whatever `duration` allows.
   * Default: the last time below 2^22 seconds on the clip-time grid, the limit
   * of an annotation's times (#1141). Pass `Infinity` in a unit with no limit
   * of its own (ticks: their seconds depend on the tempo, and the store judges
   * those).
   */
  endLimit?: number;
}

export interface AnnotationBoundaryUpdate {
  annotationIndex: number;
  newTime: number;
  isDraggingStart: boolean;
  annotations: readonly AnnotationData[];
  /** The latest an end may be, in the run's unit; `Infinity` for none but `endLimit`. */
  duration: number;
  linkEndpoints: boolean;
}

/** The unit constants, resolved from `AnnotationBoundaryOptions`. */
interface BoundaryUnits {
  linkThreshold: number;
  minDuration: number;
  endLimit: number;
}

/**
 * Pure boundary-update logic of an annotation edge drag and of the boundary
 * keys, used by `@waveform-playlist/browser` and by the dawcore annotation
 * elements, and exported for a custom annotation UI. Returns a NEW array;
 * never mutates inputs. Expects annotations in time order that do not
 * overlap; an overlapping list is invalid data (maintainer, #748), and an
 * out-of-order one is too (the annotation store keeps its list in time order,
 * core's `compareAnnotationOrder`).
 *
 * A neighbour is a hard stop: a dragged edge stops at the neighbour's edge,
 * and the neighbour does not move (#748). With `linkEndpoints`, a neighbour
 * whose edge is within the link threshold is carried instead: its edge moves
 * with the dragged edge, which stops where the neighbour reaches the minimum
 * duration. Annotations further along never move. A start stops at 0, an end
 * at `duration` and at `options.endLimit` (by default the last time below the
 * clip-time limit, #1141), and never below its start.
 */
export function updateAnnotationBoundaries(
  params: AnnotationBoundaryUpdate,
  options: AnnotationBoundaryOptions = {}
): AnnotationData[] {
  const units: BoundaryUnits = {
    linkThreshold: options.linkThreshold ?? LINK_THRESHOLD,
    minDuration: options.minDuration ?? MIN_ANNOTATION_DURATION,
    endLimit: options.endLimit ?? LATEST_SECONDS_END,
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
  // The 0 bound comes last: an annotation already shorter than the minimum
  // stays inside the timeline (#748).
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
  } else {
    // A hard stop at the previous annotation's end (#748).
    updated[annotationIndex] = { ...annotation, start: Math.max(start, prev.end) };
  }
  return updated;
}

function moveEnd(
  { annotationIndex, newTime, annotations, duration, linkEndpoints }: AnnotationBoundaryUpdate,
  { linkThreshold, minDuration, endLimit }: BoundaryUnits
): AnnotationData[] {
  const updated = [...annotations];
  const annotation = annotations[annotationIndex];
  const next = annotations[annotationIndex + 1] as AnnotationData | undefined;
  // Unlike the start, the minimum comes after `duration`: an annotation that
  // starts at or after `duration` keeps its end after its start (start +
  // minimum). `endLimit` comes last, as the 0 bound of a start does (#748):
  // an annotation that starts within the minimum of the limit stays inside it,
  // shorter than the minimum, since the store refuses an end past it (#1141).
  // Never below the start: a start a hair above the last grid time below the
  // limit (app data; the grid takes it) keeps an end equal to it.
  const end = Math.max(
    annotation.start,
    Math.min(Math.max(annotation.start + minDuration, Math.min(newTime, duration)), endLimit)
  );

  if (!next) {
    updated[annotationIndex] = { ...annotation, end };
  } else if (linkEndpoints && Math.abs(next.start - annotation.end) < linkThreshold) {
    // As in moveStart: the linked edge takes the dragged edge's position, no
    // later than the next annotation's minimum duration allows.
    const shared = Math.min(end, Math.max(next.end - minDuration, next.start));
    updated[annotationIndex] = { ...annotation, end: shared };
    updated[annotationIndex + 1] = { ...next, start: shared };
  } else {
    // A hard stop at the next annotation's start (#748).
    updated[annotationIndex] = { ...annotation, end: Math.min(end, next.start) };
  }
  return updated;
}
