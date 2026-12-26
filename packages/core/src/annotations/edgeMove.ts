import type { AnnotationData } from '../types/annotations';
import {
  ANNOTATION_LINK_THRESHOLD_TICKS,
  annotationMinDurationTicks,
  updateAnnotationBoundaries,
} from './boundaries';
import { mergeBoundaryEdges, tickSpaceData } from './edgeMerge';
import type { AnnotationEdge, AnnotationEdgeLimits, AnnotationTempo } from './edgeTypes';
import { isTickBasedAnnotation } from './listRules';

/** A move of one edge by an amount: what a boundary key does. */
export interface AnnotationEdgeMove extends AnnotationEdgeLimits {
  /** The annotation whose edge moves. */
  id: string;
  edge: AnnotationEdge;
  /** How far, in seconds; negative for earlier. */
  by: number;
  /** The tempo for a tick-based list; null when there is none. */
  tempo: AnnotationTempo | null;
}

interface EdgeRun extends AnnotationEdgeLimits {
  /** The list the edge moves in. */
  current: readonly AnnotationData[];
  index: number;
  edge: AnnotationEdge;
  /** Where the edge goes, in the unit of the list. */
  to: number;
  /** The tempo of a tick-based list; null for one in seconds. */
  tempo: AnnotationTempo | null;
  /** The list whose seconds an edge back at its tick gets. */
  origin: readonly AnnotationData[];
}

/**
 * One edge of `current` put at `to`, by the rules of `updateAnnotationBoundaries`,
 * in ticks over a tick-based list. `current` itself when nothing moved.
 */
export function putEdge(run: EdgeRun): readonly AnnotationData[] {
  const { current, index, edge, to, tempo, origin, linkEndpoints, duration = Infinity } = run;
  const base = tempo ? current.map(tickSpaceData) : current;
  // The whole tick at or before it, which the edge can be on.
  const latest =
    tempo && Number.isFinite(duration) ? Math.floor(tempo.secondsToTicks(duration)) : duration;
  const results = updateAnnotationBoundaries(
    {
      annotationIndex: index,
      newTime: to,
      isDraggingStart: edge === 'start',
      annotations: base,
      duration: latest,
      linkEndpoints,
    },
    tempo
      ? {
          linkThreshold: ANNOTATION_LINK_THRESHOLD_TICKS,
          minDuration: annotationMinDurationTicks(tempo.ppqn),
          // Ticks have no limit of their own: the store judges their seconds (#1141).
          endLimit: Infinity,
        }
      : {}
  );
  return mergeBoundaryEdges({
    current,
    base,
    results,
    draggedId: current[index].id,
    draggedEdge: edge,
    tempo,
    origin,
  });
}

/** `by` seconds from `tick`, in ticks at the tempo there: one tick at the least (#1099). */
function tickStep(tick: number, by: number, tempo: AnnotationTempo): number {
  const from = tempo.ticksToSeconds(tick);
  const step = tempo.secondsToTicks(from + by) - tempo.secondsToTicks(from);
  return Math.abs(step) < 1 ? Math.sign(by) : step;
}

/**
 * `current` with one edge moved by an amount of time, as the boundary keys of
 * both editors move it (`[`, `]`, `{`, `}`), by the rules of an edge drag: a
 * neighbour is a hard stop, or is carried with `linkEndpoints`, and an
 * annotation keeps the minimum length (`updateAnnotationBoundaries`). In a
 * tick-based list the edge lands on a whole tick and moves by one tick at the
 * least, unless something stops it.
 *
 * Returns `current` itself when nothing moved or the id is not in it, and
 * null for a tick-based annotation without a tempo: nothing says how many
 * ticks the time is.
 */
export function moveAnnotationEdge(
  current: readonly AnnotationData[],
  { id, edge, by, tempo, linkEndpoints, duration }: AnnotationEdgeMove
): readonly AnnotationData[] | null {
  const index = current.findIndex((a) => a.id === id);
  if (index < 0) return current;
  const annotation = current[index];
  const run = { current, index, edge, origin: current, linkEndpoints, duration };
  if (!isTickBasedAnnotation(annotation)) {
    return putEdge({ ...run, to: annotation[edge] + by, tempo: null });
  }
  if (!tempo) return null;
  const tick = (edge === 'start' ? annotation.startTick : annotation.endTick) as number;
  return putEdge({ ...run, to: tick + tickStep(tick, by, tempo), tempo });
}
