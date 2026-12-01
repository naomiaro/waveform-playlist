import type { AnnotationData } from '@waveform-playlist/core';

/** The unit of a boundary-math run: seconds, or ticks (see `tickSpaceData`). */
export type EdgeUnit = 'seconds' | 'ticks';

/** The editor's tempo conversions, as the merge needs them. */
export interface EdgeConverters {
  ticksToSeconds(ticks: number): number;
  secondsToTicks(seconds: number): number;
}

/** The edge fields a merge may write; a field left out is not written. */
type EdgeFields = Pick<AnnotationData, 'start' | 'end'> &
  Partial<Pick<AnnotationData, 'startTick' | 'endTick'>>;

type EdgeKey = 'start' | 'end';

const EDGE_KEYS = ['start', 'end', 'startTick', 'endTick'] as const;
const TICK_KEY = { start: 'startTick', end: 'endTick' } as const;

type ById = ReadonlyMap<string, AnnotationData>;

/** Tick-based iff both ticks are set (the authority rule): the store's optional
 *  ticks or an element's declared ones (`null` when unset). */
export function isTickBased(a: { startTick?: number | null; endTick?: number | null }): boolean {
  return a.startTick != null && a.endTick != null;
}

/**
 * An annotation in tick space: a tick-based one puts its ticks in start/end;
 * a seconds-based one has its seconds converted, so mixed-track link and
 * collision math runs in one unit.
 */
export function tickSpaceData(a: AnnotationData, convert: EdgeConverters): AnnotationData {
  if (isTickBased(a)) {
    return { ...a, start: a.startTick as number, end: a.endTick as number };
  }
  return { ...a, start: convert.secondsToTicks(a.start), end: convert.secondsToTicks(a.end) };
}

/** The ids whose edges `results` changed against `snapshot` (to grow `touched`). */
export function edgeChangedIds(
  snapshot: readonly AnnotationData[],
  results: readonly AnnotationData[]
): string[] {
  const before = new Map(snapshot.map((a) => [a.id, a]));
  return results
    .filter((r) => {
      const was = before.get(r.id);
      return was !== undefined && (was.start !== r.start || was.end !== r.end);
    })
    .map((r) => r.id);
}

export interface MergeBoundaryArgs {
  current: readonly AnnotationData[];
  snapshot: readonly AnnotationData[];
  results: readonly AnnotationData[];
  touched: ReadonlySet<string>;
  draggedId: string;
  draggedEdge: EdgeKey;
  unit: EdgeUnit;
  convert: EdgeConverters;
  maxSeconds: number;
  /** The store's list at drag start (store units): an edge the result left
   *  at the snapshot is written back from here. */
  origin: readonly AnnotationData[];
}

interface Lookup {
  args: MergeBoundaryArgs;
  current: ById;
  snapshot: ById;
  origin: ById;
}

/** A result value in tick space. */
function toTicks(value: number, { unit, convert }: MergeBoundaryArgs): number {
  return unit === 'ticks' ? value : convert.secondsToTicks(value);
}

/** Set one edge's seconds, and its tick when the annotation is tick-based. */
function withEdge<T extends Partial<EdgeFields>>(
  fields: T,
  key: EdgeKey,
  tick: number,
  seconds: number,
  tickBased: boolean
): T {
  return tickBased
    ? { ...fields, [key]: seconds, [TICK_KEY[key]]: tick }
    : { ...fields, [key]: seconds };
}

/** The fields of one edge. An edge the result left at the snapshot comes back
 *  from `origin` (no round trip through the other unit). A moved edge is a
 *  whole tick and its seconds, except a seconds-based annotation's edge in a
 *  seconds run, which is the result itself. */
function edgeFields(
  key: EdgeKey,
  now: AnnotationData,
  was: AnnotationData,
  start: AnnotationData,
  result: AnnotationData,
  args: MergeBoundaryArgs
): Partial<EdgeFields> {
  const tickBased = isTickBased(now);
  const originTick = start[TICK_KEY[key]];
  if (result[key] === was[key] && (!tickBased || originTick != null)) {
    return withEdge({}, key, originTick as number, start[key], tickBased);
  }
  if (args.unit === 'seconds' && !tickBased) return { [key]: result[key] };
  const tick = Math.round(toTicks(result[key], args));
  return withEdge({}, key, tick, args.convert.ticksToSeconds(tick), tickBased);
}

function annotationEdges(result: AnnotationData, lookup: Lookup): EdgeFields | undefined {
  const now = lookup.current.get(result.id);
  const was = lookup.snapshot.get(result.id);
  const start = lookup.origin.get(result.id);
  if (!now || !was || !start) return undefined;
  return {
    ...edgeFields('start', now, was, start, result, lookup.args),
    ...edgeFields('end', now, was, start, result, lookup.args),
  } as EdgeFields;
}

/** The first whole tick near `t` whose seconds `fits`: the nearest one, then
 *  the other side, then one further each way (a float conversion can put an
 *  exact tick one ulp across a bound); undefined when none fits. */
function pickTick(
  t: number,
  fits: (seconds: number) => boolean,
  toSeconds: (tick: number) => number
): number | undefined {
  const floor = Math.floor(t);
  const ceil = Math.ceil(t);
  return [Math.round(t), floor, ceil, floor - 1, ceil + 1].find((tick) => fits(toSeconds(tick)));
}

/** [lo, hi] in seconds for the dragged edge: not past `ownLimit` (its own
 *  other edge), not past `nbLimit` (the near edge of a neighbour it did not
 *  carry, the far edge of one it carried), and an end no later than
 *  max(maxSeconds, the core's result): the clamp takes back only what the
 *  rounding added (#748). */
function edgeBounds(
  key: EdgeKey,
  ownLimit: number,
  nbLimit: number | undefined,
  coreSeconds: number,
  maxSeconds: number
): [number, number] {
  if (key === 'end') {
    return [ownLimit, Math.min(nbLimit ?? Infinity, Math.max(maxSeconds, coreSeconds))];
  }
  return [nbLimit ?? -Infinity, ownLimit];
}

/** The dragged edge's whole tick: one in the bounds that leaves the dragged
 *  annotation and a carried neighbour longer than zero (a tick-based one at
 *  least one tick long); undefined when none does (bounds narrower than a
 *  tick). */
function chooseTick(
  t: number,
  key: EdgeKey,
  own: EdgeFields,
  nb: EdgeFields | undefined,
  carried: boolean,
  coreSeconds: number,
  { convert, maxSeconds }: MergeBoundaryArgs
): number | undefined {
  const other: EdgeKey = key === 'end' ? 'start' : 'end';
  const nbLimit = nb ? nb[carried ? key : other] : undefined;
  const [lo, hi] = edgeBounds(key, own[other], nbLimit, coreSeconds, maxSeconds);
  const inRange = (seconds: number) => seconds >= lo && seconds <= hi;
  const nbFar = carried ? nbLimit : undefined;
  const keepsLength = (seconds: number) =>
    inRange(seconds) && seconds !== own[other] && seconds !== nbFar;
  return pickTick(t, keepsLength, convert.ticksToSeconds);
}

/** The whole tick on the neighbour's side of `coreSeconds` (after it for an
 *  end drag, before it for a start drag): the nearest one, or the next one
 *  away when that is on the dragged side, compared in seconds so a float
 *  conversion cannot leave it one ulp on the dragged side. */
function sideTick(t: number, key: EdgeKey, coreSeconds: number, convert: EdgeConverters): number {
  const away = key === 'end' ? 1 : -1;
  const tick = Math.round(t);
  return away * (convert.ticksToSeconds(tick) - coreSeconds) < 0 ? tick + away : tick;
}

/** The no-fit case of a tick-based dragged edge: the dragged edge and the
 *  meeting edge of a carried neighbour keep their values in `current` (each
 *  a tick and its seconds, or seconds alone), as before this move. */
function keepCurrentPair(
  edges: ReadonlyMap<string, EdgeFields>,
  key: EdgeKey,
  dragged: AnnotationData,
  nb: AnnotationData | undefined
): ReadonlyMap<string, EdgeFields> {
  const keep = (fields: EdgeFields, a: AnnotationData, edge: EdgeKey): EdgeFields =>
    withEdge(fields, edge, a[TICK_KEY[edge]] as number, a[edge], isTickBased(a));
  const next = new Map(edges);
  const own = edges.get(dragged.id);
  if (own) next.set(dragged.id, keep(own, dragged, key));
  const nbFields = nb && edges.get(nb.id);
  if (nb && nbFields) next.set(nb.id, keep(nbFields, nb, key === 'end' ? 'start' : 'end'));
  return next;
}

/**
 * The dragged edge and the neighbour edge that meets it. The dragged edge
 * becomes one whole tick, shared with a neighbour it carried so the two meet
 * exactly (#747); with a neighbour it did not carry, the tick rounds toward
 * the dragged annotation instead of crossing the neighbour. See `edgeBounds`
 * and `chooseTick`. In a seconds run this applies only when a tick is
 * involved: a tick-based neighbour the result carried, or a dragged
 * annotation that the page made tick-based during the drag. A neighbour's
 * edge is always its tick's seconds. The timeline clamp is a bound of the
 * tick choice: an end goes no later than max(maxSeconds, the core's result).
 *
 * When no whole tick fits (the room between the dragged annotation's other
 * edge and the core's result is narrower than a tick, or its only tick would
 * leave an annotation at zero length: past the timeline end at a very slow
 * tempo), the two do not meet: a seconds-based dragged edge keeps the core's
 * result and the carried neighbour takes the whole tick on its own side of it
 * (a gap under one tick). A tick-based dragged edge (in a seconds run, only
 * after the page made it tick-based mid-drag) has no valid tick on its own
 * side either (floor would leave it at zero length or inverted), so it and
 * the carried neighbour's edge keep their current values (`keepCurrentPair`).
 */
function settleDraggedEdge(
  edges: ReadonlyMap<string, EdgeFields>,
  lookup: Lookup
): ReadonlyMap<string, EdgeFields> {
  const { args } = lookup;
  const key = args.draggedEdge;
  const meetKey: EdgeKey = key === 'end' ? 'start' : 'end';
  const index = args.results.findIndex((r) => r.id === args.draggedId);
  const own = edges.get(args.draggedId);
  const dragged = lookup.current.get(args.draggedId);
  const was = lookup.snapshot.get(args.draggedId);
  if (index === -1 || !own || !dragged || !was) return edges;

  const result = args.results[index][key];
  const nb = args.results[key === 'end' ? index + 1 : index - 1] as AnnotationData | undefined;
  const nbNow = nb && lookup.current.get(nb.id);
  const nbWas = nb && lookup.snapshot.get(nb.id);
  const carried = !!nb && !!nbNow && !!nbWas && nb[meetKey] !== nbWas[meetKey];
  const ticksInvolved =
    args.unit === 'ticks' || isTickBased(dragged) || (carried && isTickBased(nbNow!));
  if ((result === was[key] && !carried) || !ticksInvolved) return edges;

  const nbFields = nbNow ? (edges.get(nbNow.id) ?? nbNow) : undefined;
  const coreSeconds = args.unit === 'ticks' ? args.convert.ticksToSeconds(result) : result;
  const t = toTicks(result, args);
  const fit = chooseTick(t, key, own, nbFields, carried, coreSeconds, args);
  if (fit === undefined && isTickBased(dragged)) {
    return keepCurrentPair(edges, key, dragged, carried ? nbNow : undefined);
  }
  const ownTick = fit ?? Math.round(t);
  const keepsCore = fit === undefined;
  const nbTick = keepsCore ? sideTick(t, key, coreSeconds, args.convert) : ownTick;
  const seconds = keepsCore ? coreSeconds : args.convert.ticksToSeconds(ownTick);

  const next = new Map(edges);
  next.set(args.draggedId, withEdge(own, key, ownTick, seconds, isTickBased(dragged)));
  if (carried && nbNow && nbFields) {
    const nbSeconds = args.convert.ticksToSeconds(nbTick);
    next.set(nbNow.id, withEdge(nbFields, meetKey, nbTick, nbSeconds, isTickBased(nbNow)));
  }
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
 * Merge boundary-math results into the CURRENT list. `results` are in `unit`
 * (tick space for 'ticks', as `tickSpaceData` builds it), computed over
 * `snapshot`; `origin` is the store's list at drag start. Writes, for the
 * dragged annotation and each id in `touched` or changed by `results` against
 * `snapshot`, only the edge fields that differ from `current`; every other
 * field and annotation is kept, and an id `current` no longer holds is skipped.
 *
 * An edge the result left at the snapshot is written back from `origin`. A
 * moved edge is a whole tick and its seconds (a tick-based annotation gets
 * both; a seconds-based one in a ticks run gets the seconds), except that a
 * seconds-based annotation in a seconds run gets the result. The dragged edge
 * and a neighbour edge it carried share one tick and meet exactly (#747),
 * unless no whole tick fits between the dragged annotation's other edge and
 * the core's result; see `settleDraggedEdge`. Returns `current` when nothing
 * differs.
 */
export function mergeBoundaryEdges(args: MergeBoundaryArgs): readonly AnnotationData[] {
  const { current, snapshot, results, touched, draggedId, origin } = args;
  const ids = new Set([...touched, ...edgeChangedIds(snapshot, results), draggedId]);
  const lookup: Lookup = {
    args,
    current: new Map(current.map((a) => [a.id, a])),
    snapshot: new Map(snapshot.map((a) => [a.id, a])),
    origin: new Map(origin.map((a) => [a.id, a])),
  };
  const computed = new Map<string, EdgeFields>();
  for (const result of results) {
    const fields = ids.has(result.id) ? annotationEdges(result, lookup) : undefined;
    if (fields) computed.set(result.id, fields);
  }
  const edges = settleDraggedEdge(computed, lookup);
  const next = current.map((a) => withEdges(a, edges.get(a.id)));
  return next.some((a, i) => a !== current[i]) ? next : current;
}
