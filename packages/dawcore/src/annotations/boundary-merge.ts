import type { AnnotationData } from '@waveform-playlist/core';

/** The unit of a boundary-math run: seconds over a seconds list, ticks over a tick list (see `tickSpaceData`). */
export type EdgeUnit = 'seconds' | 'ticks';

/** The editor's tempo conversions, as the merge needs them. */
export interface EdgeConverters {
  ticksToSeconds(ticks: number): number;
  secondsToTicks(seconds: number): number;
}

type EdgeKey = 'start' | 'end';

/** The edge fields a merge writes for one annotation; a field left out is not written. */
type EdgeFields = Partial<Pick<AnnotationData, 'start' | 'end' | 'startTick' | 'endTick'>>;

const EDGE_KEYS = ['start', 'end', 'startTick', 'endTick'] as const;
const TICK_KEY = { start: 'startTick', end: 'endTick' } as const;
const OTHER: Record<EdgeKey, EdgeKey> = { start: 'end', end: 'start' };

/**
 * A tick-based annotation in tick space: its ticks in start/end, so the link
 * and collision math runs on ticks. A ticks run is made only over a tick list
 * (a list is one kind, #960).
 */
export function tickSpaceData(a: AnnotationData): AnnotationData {
  return { ...a, start: a.startTick as number, end: a.endTick as number };
}

/** The ids whose start or end `results` changed against `base`. */
export function edgeChangedIds(
  base: readonly AnnotationData[],
  results: readonly AnnotationData[]
): string[] {
  const before = new Map(base.map((a) => [a.id, a]));
  return results
    .filter((r) => {
      const was = before.get(r.id);
      return was !== undefined && (was.start !== r.start || was.end !== r.end);
    })
    .map((r) => r.id);
}

interface MergeBoundaryArgs {
  /** The store's list now. */
  current: readonly AnnotationData[];
  /** The list `results` were computed over, in `unit` (tick space for 'ticks'):
   *  `current` for a drag move, the list read before the write for a boundary key. */
  base: readonly AnnotationData[];
  /** The core's boundary math over `base`, in `unit`. */
  results: readonly AnnotationData[];
  draggedId: string;
  draggedEdge: EdgeKey;
  unit: EdgeUnit;
  /** The tempo conversions; read in a ticks run only. */
  convert: EdgeConverters;
  maxSeconds: number;
  /** The store's list when the gesture began: an edge whose tick comes back to
   *  its tick there gets its seconds there (no round trip through the tempo). */
  origin: readonly AnnotationData[];
}

interface Lookup {
  args: MergeBoundaryArgs;
  current: ReadonlyMap<string, AnnotationData>;
  base: ReadonlyMap<string, AnnotationData>;
  origin: ReadonlyMap<string, AnnotationData>;
}

/** The seconds of an edge at `tick`: its seconds at the gesture's start when its tick was `tick` then. */
function secondsAt(id: string, key: EdgeKey, tick: number, lookup: Lookup): number {
  const start = lookup.origin.get(id);
  return start && start[TICK_KEY[key]] === tick
    ? start[key]
    : lookup.args.convert.ticksToSeconds(tick);
}

/** One moved edge: the result in a seconds run; a whole tick and its seconds in a ticks run. */
function movedEdge(id: string, key: EdgeKey, value: number, lookup: Lookup): EdgeFields {
  if (lookup.args.unit === 'seconds') return { [key]: value };
  const tick = Math.round(value);
  return { [key]: secondsAt(id, key, tick, lookup), [TICK_KEY[key]]: tick };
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

/** The first whole tick near `t` whose seconds `fits`: the nearest one, then
 *  the other side, then one further each way (a float conversion can put an
 *  exact tick one ulp across a bound); undefined when none fits. */
function pickTick(t: number, fits: (tick: number) => boolean): number | undefined {
  const floor = Math.floor(t);
  const ceil = Math.ceil(t);
  return [Math.round(t), floor, ceil, floor - 1, ceil + 1].find(fits);
}

/** [lo, hi] in ticks for the dragged edge: not past `ownLimit` (its own
 *  other edge), not past `nbLimit` (the near edge of a neighbour it did not
 *  carry, the far edge of one it carried), and an end no later than
 *  max(maxTicks, the core's result): the clamp takes back only what the
 *  rounding added (#748). In ticks, the unit the store judges a tick list in
 *  (#960), so the choice holds whatever the seconds hold. */
function edgeBounds(
  key: EdgeKey,
  ownLimit: number,
  nbLimit: number | undefined,
  coreTick: number,
  maxTicks: number
): [number, number] {
  if (key === 'end') {
    return [ownLimit, Math.min(nbLimit ?? Infinity, Math.max(maxTicks, coreTick))];
  }
  return [nbLimit ?? -Infinity, ownLimit];
}

/** One edge's tick: the merge's value when it moved, else the current one. */
function edgeTick(edges: ReadonlyMap<string, EdgeFields>, a: AnnotationData, key: EdgeKey): number {
  const tickKey = TICK_KEY[key];
  return (edges.get(a.id)?.[tickKey] ?? a[tickKey]) as number;
}

/** `edges` without one edge of `id` (seconds and tick): that edge keeps its current value. */
function withoutEdge(
  edges: ReadonlyMap<string, EdgeFields>,
  id: string,
  key: EdgeKey
): Map<string, EdgeFields> {
  const next = new Map(edges);
  const fields = edges.get(id);
  if (fields) {
    const tickKey = TICK_KEY[key];
    next.set(
      id,
      Object.fromEntries(Object.entries(fields).filter(([k]) => k !== key && k !== tickKey))
    );
  }
  return next;
}

/**
 * A ticks run's dragged edge and the neighbour edge that meets it. The
 * dragged edge becomes one whole tick, shared with a neighbour it carried so
 * the two meet exactly (#747); with a neighbour it did not carry, the tick
 * rounds toward the dragged annotation instead of crossing the neighbour.
 * The tick leaves the dragged annotation and a carried neighbour longer than
 * zero, and an end goes no later than max(maxSeconds, the core's result).
 *
 * When no whole tick fits (the room between the dragged annotation's other
 * edge and the core's result is narrower than a tick, or its only tick would
 * leave an annotation at zero length: past the timeline end at a very slow
 * tempo), the dragged edge and the carried neighbour's edge keep their
 * current values.
 */
function settleDraggedEdge(
  edges: ReadonlyMap<string, EdgeFields>,
  lookup: Lookup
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

  const ownLimit = edgeTick(edges, dragged, meetKey);
  const nbLimit = nbNow ? edgeTick(edges, nbNow, carried ? key : meetKey) : undefined;
  const maxTicks =
    args.maxSeconds === Infinity ? Infinity : args.convert.secondsToTicks(args.maxSeconds);
  const [lo, hi] = edgeBounds(key, ownLimit, nbLimit, result, maxTicks);
  const nbFar = carried ? nbLimit : undefined;
  const fits = (tick: number) => tick >= lo && tick <= hi && tick !== ownLimit && tick !== nbFar;
  const tick = pickTick(result, fits);

  if (tick === undefined) {
    const kept = withoutEdge(edges, args.draggedId, key);
    return carried && nbNow ? withoutEdge(kept, nbNow.id, meetKey) : kept;
  }
  const meet = (id: string, edge: EdgeKey): EdgeFields => ({
    ...edges.get(id),
    [edge]: secondsAt(id, edge, tick, lookup),
    [TICK_KEY[edge]]: tick,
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
 * Merge boundary-math results into the CURRENT list. `results` are the core's
 * math over `base`, a list in `unit` (tick space for 'ticks', as
 * `tickSpaceData` builds it): `current` itself for a drag move, the list read
 * before the write's flush for a boundary key. Writes only the edges the results moved; every
 * other field and annotation is kept. A moved edge in a seconds run is the
 * result. In a ticks run it is a whole tick and its seconds (the seconds it
 * had in `origin` when it comes back to its tick there), and the dragged edge
 * and a neighbour edge it carried share one tick and meet exactly (#747); see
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
  const edges = args.unit === 'ticks' ? settleDraggedEdge(moved, lookup) : moved;
  const next = current.map((a) => withEdges(a, edges.get(a.id)));
  return next.some((a, i) => a !== current[i]) ? next : current;
}
