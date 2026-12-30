import type { AnnotationData } from '../types/annotations';
import { BEAT_UNITS_PER_QUARTER, beatUnits } from '../beatTime';
import type { SongTempo } from '../tempoMap';
import { updateAnnotationBoundaries } from './boundaries';
import { mergeBoundaryEdges, unitSpaceData } from './edgeMerge';
import type { AnnotationEdge, AnnotationEdgeLimits } from './edgeTypes';
import { isBeatBasedAnnotation } from './listRules';

/** What limits an edge in a beat-based list, in units of the beat grid. */
const BEAT_LIMITS = {
  /** Closer than half a unit is the same place. */
  linkThreshold: 0.5,
  /** A 128th note. */
  minDuration: BEAT_UNITS_PER_QUARTER / 32,
  // Beats have no limit here: the store judges their seconds (#1141).
  endLimit: Infinity,
};

/** A move of one edge by an amount: what a boundary key does. */
export interface AnnotationEdgeMove extends AnnotationEdgeLimits {
  /** The annotation whose edge moves. */
  id: string;
  edge: AnnotationEdge;
  /** How far, in seconds; negative for earlier. */
  by: number;
  /** The tempo for a beat-based list; null when there is none. */
  tempo: SongTempo | null;
}

interface EdgeRun extends AnnotationEdgeLimits {
  /** The list the edge moves in. */
  current: readonly AnnotationData[];
  index: number;
  edge: AnnotationEdge;
  /** Where the edge goes: in seconds, or in units of the beat grid. */
  to: number;
  /** The tempo of a beat-based list; null for one in seconds. */
  tempo: SongTempo | null;
  /** The list whose seconds an edge back at its beat gets. */
  origin: readonly AnnotationData[];
}

/**
 * One edge of `current` put at `to`, by the rules of `updateAnnotationBoundaries`,
 * in units of the beat grid over a beat-based list. `current` itself when nothing moved.
 */
export function putEdge(run: EdgeRun): readonly AnnotationData[] {
  const { current, index, edge, to, tempo, origin, linkEndpoints, duration = Infinity } = run;
  const base = tempo ? current.map(unitSpaceData) : current;
  // The whole unit at or before it, which the edge can be on.
  const latest =
    tempo && Number.isFinite(duration)
      ? Math.floor(tempo.secondsToBeat(duration) * BEAT_UNITS_PER_QUARTER)
      : duration;
  const results = updateAnnotationBoundaries(
    {
      annotationIndex: index,
      newTime: to,
      isDraggingStart: edge === 'start',
      annotations: base,
      duration: latest,
      linkEndpoints,
    },
    tempo ? BEAT_LIMITS : {}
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

/**
 * `current` with one edge moved by an amount of time, as the boundary keys of
 * both editors move it (`[`, `]`, `{`, `}`), by the rules of an edge drag: a
 * neighbour is a hard stop, or is carried with `linkEndpoints`, and an
 * annotation keeps the minimum length (`updateAnnotationBoundaries`).
 *
 * Returns `current` itself when nothing moved or the id is not in it, and
 * null for a beat-based annotation without a tempo: nothing says how many
 * beats the time is.
 */
export function moveAnnotationEdge(
  current: readonly AnnotationData[],
  { id, edge, by, tempo, linkEndpoints, duration }: AnnotationEdgeMove
): readonly AnnotationData[] | null {
  const index = current.findIndex((a) => a.id === id);
  if (index < 0) return current;
  const annotation = current[index];
  const run = { current, index, edge, origin: current, linkEndpoints, duration };
  if (!isBeatBasedAnnotation(annotation)) {
    return putEdge({ ...run, to: annotation[edge] + by, tempo: null });
  }
  if (!tempo) return null;
  const beat = (edge === 'start' ? annotation.startBeat : annotation.endBeat) as number;
  return putEdge({
    ...run,
    to: beatUnits(tempo.secondsToBeat(tempo.beatToSeconds(beat) + by)),
    tempo,
  });
}
