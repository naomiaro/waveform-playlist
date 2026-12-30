/**
 * What an edit of an edge writes into the list (`edgeMove.ts`, `edgeDrag.ts`):
 * the results of the boundary math merged into it, in whole units of the beat
 * grid for a beat-based list. Internal to core.
 */
import type { AnnotationData } from '../types/annotations';
import { beatOfUnits, beatUnits } from '../beatTime';
import type { SongTempo } from '../tempoMap';
import type { AnnotationEdge } from './edgeTypes';

/** The edge fields a merge writes for one annotation; a field left out is not written. */
type EdgeFields = Partial<Pick<AnnotationData, 'start' | 'end' | 'startBeat' | 'endBeat'>>;

const EDGE_KEYS = ['start', 'end', 'startBeat', 'endBeat'] as const;
const BEAT_KEY = { start: 'startBeat', end: 'endBeat' } as const;
const OTHER: Record<AnnotationEdge, AnnotationEdge> = { start: 'end', end: 'start' };

/**
 * A beat-based annotation with the units of its beats in start/end, so the link
 * and collision math runs on whole numbers. A run in beats is made only over a
 * list in beats (a list is one kind, #960).
 */
export function unitSpaceData(a: AnnotationData): AnnotationData {
  return { ...a, start: beatUnits(a.startBeat as number), end: beatUnits(a.endBeat as number) };
}

interface MergeBoundaryArgs {
  /** The store's list now. */
  current: readonly AnnotationData[];
  /** The list `results` were computed over: `current`, in units (`unitSpaceData`) for a run in beats. */
  base: readonly AnnotationData[];
  /** The boundary math over `base`. */
  results: readonly AnnotationData[];
  draggedId: string;
  draggedEdge: AnnotationEdge;
  /** The tempo of a run in beats; null for a run in seconds. */
  tempo: SongTempo | null;
  /** The store's list when the gesture began: an edge that comes back to its
   *  beat there gets its beat and seconds there (no round trip through the tempo). */
  origin: readonly AnnotationData[];
}

interface Lookup {
  args: MergeBoundaryArgs;
  current: ReadonlyMap<string, AnnotationData>;
  base: ReadonlyMap<string, AnnotationData>;
  origin: ReadonlyMap<string, AnnotationData>;
}

/** An edge at `units` of the beat grid: as it was at the gesture's start when it was there then. */
function edgeAt(
  id: string,
  key: AnnotationEdge,
  units: number,
  tempo: SongTempo,
  origin: Lookup['origin']
): EdgeFields {
  const beatKey = BEAT_KEY[key];
  const start = origin.get(id);
  if (start && beatUnits(start[beatKey] as number) === units) {
    return { [key]: start[key], [beatKey]: start[beatKey] };
  }
  const beat = beatOfUnits(units);
  return { [key]: tempo.beatToSeconds(beat), [beatKey]: beat };
}

/** One moved edge: the result in a seconds run; a beat and its seconds in a run in beats. */
function movedEdge(id: string, key: AnnotationEdge, value: number, lookup: Lookup): EdgeFields {
  const { tempo } = lookup.args;
  if (!tempo) return { [key]: value };
  return edgeAt(id, key, Math.round(value), tempo, lookup.origin);
}

/** The fields of every edge `results` moved against `base`. */
function movedEdges(lookup: Lookup): Map<string, EdgeFields> {
  const edges = new Map<string, EdgeFields>();
  for (const result of lookup.args.results) {
    const was = lookup.base.get(result.id);
    if (!was) continue;
    let fields: EdgeFields = {};
    for (const key of ['start', 'end'] as const) {
      if (result[key] !== was[key]) {
        fields = { ...fields, ...movedEdge(result.id, key, result[key], lookup) };
      }
    }
    if (Object.keys(fields).length > 0) edges.set(result.id, fields);
  }
  return edges;
}

/** [lo, hi] in units for the dragged edge: not past `ownLimit` (its own
 *  other edge) and not past `nbLimit` (the near edge of a neighbour it did
 *  not carry, the far edge of one it carried). No end of the timeline: it has
 *  none (#851). In the units the store judges a list in beats in (#960), so
 *  the choice holds whatever the seconds hold. */
function edgeBounds(
  key: AnnotationEdge,
  ownLimit: number,
  nbLimit: number | undefined
): [number, number] {
  if (key === 'end') return [ownLimit, nbLimit ?? Infinity];
  return [nbLimit ?? -Infinity, ownLimit];
}

/** One edge's units: the merge's value when it moved, else the current one. */
function edgeUnits(
  edges: ReadonlyMap<string, EdgeFields>,
  a: AnnotationData,
  key: AnnotationEdge
): number {
  const beatKey = BEAT_KEY[key];
  return beatUnits((edges.get(a.id)?.[beatKey] ?? a[beatKey]) as number);
}

/** `edges` without one edge of `id` (seconds and beat): that edge keeps its current value. */
function withoutEdge(
  edges: ReadonlyMap<string, EdgeFields>,
  id: string,
  key: AnnotationEdge
): Map<string, EdgeFields> {
  const next = new Map(edges);
  const fields = edges.get(id);
  if (fields) {
    const beatKey = BEAT_KEY[key];
    next.set(
      id,
      Object.fromEntries(Object.entries(fields).filter(([k]) => k !== key && k !== beatKey))
    );
  }
  return next;
}

/**
 * A run in beats: its dragged edge and the neighbour edge that meets it. The
 * dragged edge is one place, shared with a neighbour it carried so the two meet
 * exactly (#747), and not past one it did not carry. The place leaves the
 * dragged annotation and a carried neighbour longer than zero. The timeline
 * sets no limit: it has no end (#851).
 *
 * When the place does not fit, the dragged edge and the carried neighbour's
 * edge keep their current values.
 */
function settleDraggedEdge(
  edges: ReadonlyMap<string, EdgeFields>,
  lookup: Lookup,
  tempo: SongTempo
): ReadonlyMap<string, EdgeFields> {
  const { args } = lookup;
  const key = args.draggedEdge;
  const meetKey = OTHER[key];
  const index = args.results.findIndex((r) => r.id === args.draggedId);
  const was = lookup.base.get(args.draggedId);
  const dragged = lookup.current.get(args.draggedId);
  if (index === -1 || !was || !dragged) return edges;

  const result = args.results[index][key];
  const nb = args.results[key === 'end' ? index + 1 : index - 1] as AnnotationData | undefined;
  const nbWas = nb && lookup.base.get(nb.id);
  const nbNow = nb && lookup.current.get(nb.id);
  const carried = !!nb && !!nbWas && !!nbNow && nb[meetKey] !== nbWas[meetKey];
  if (result === was[key] && !carried) return edges;

  const ownLimit = edgeUnits(edges, dragged, meetKey);
  const nbLimit = nbNow ? edgeUnits(edges, nbNow, carried ? key : meetKey) : undefined;
  const [lo, hi] = edgeBounds(key, ownLimit, nbLimit);
  const nbFar = carried ? nbLimit : undefined;
  const units = Math.round(result);

  if (units < lo || units > hi || units === ownLimit || units === nbFar) {
    const kept = withoutEdge(edges, args.draggedId, key);
    return carried && nbNow ? withoutEdge(kept, nbNow.id, meetKey) : kept;
  }
  const meet = (id: string, edge: AnnotationEdge): EdgeFields => ({
    ...edges.get(id),
    ...edgeAt(id, edge, units, tempo, lookup.origin),
  });
  const next = new Map(edges);
  next.set(args.draggedId, meet(args.draggedId, key));
  if (carried && nbNow) next.set(nbNow.id, meet(nbNow.id, meetKey));
  return next;
}

/** The current annotation with the edge fields that differ, or itself. */
function withEdges(a: AnnotationData, edges: EdgeFields | undefined): AnnotationData {
  if (!edges) return a;
  const differing = EDGE_KEYS.filter((key) => edges[key] !== undefined && edges[key] !== a[key]);
  if (differing.length === 0) return a;
  return { ...a, ...Object.fromEntries(differing.map((key) => [key, edges[key]])) };
}

/**
 * Merge boundary-math results into the current list. `results` are the
 * boundary math over `base`. Writes only the edges the results moved; every
 * other field and annotation is kept. A moved edge in a seconds run is the
 * result. In a run in beats it is a beat of the grid and its seconds (those it
 * had in `origin` when it comes back to its beat there), and the dragged edge
 * and a neighbour edge it carried share one beat and meet exactly (#747); see
 * `settleDraggedEdge`. Returns `current` when nothing differs.
 */
export function mergeBoundaryEdges(args: MergeBoundaryArgs): readonly AnnotationData[] {
  const { current } = args;
  const lookup: Lookup = {
    args,
    current: new Map(current.map((a) => [a.id, a])),
    base: new Map(args.base.map((a) => [a.id, a])),
    origin: new Map(args.origin.map((a) => [a.id, a])),
  };
  const moved = movedEdges(lookup);
  const edges = args.tempo ? settleDraggedEdge(moved, lookup, args.tempo) : moved;
  const next = current.map((a) => withEdges(a, edges.get(a.id)));
  return next.some((a, i) => a !== current[i]) ? next : current;
}
