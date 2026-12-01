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

/** Tick-based iff both ticks are set (the element's authority rule). */
function isTickBased(a: AnnotationData): boolean {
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

/** The first whole tick near `t` whose seconds lie in [lo, hi]: the nearest
 *  one, then the other side, then one further each way (a float conversion
 *  can put an exact tick one ulp across a bound). Math.round when none fits. */
function pickTick(t: number, lo: number, hi: number, toSeconds: (tick: number) => number): number {
  const floor = Math.floor(t);
  const ceil = Math.ceil(t);
  const fits = [Math.round(t), floor, ceil, floor - 1, ceil + 1].find((tick) => {
    const seconds = toSeconds(tick);
    return seconds >= lo && seconds <= hi;
  });
  return fits ?? Math.round(t);
}

/** [lo, hi] in seconds for the dragged edge: not past its own other edge, not
 *  across a neighbour it did not carry, not past the other edge of a
 *  neighbour it carried, and an end no later than max(maxSeconds, the core's
 *  result): the clamp takes back only what the rounding added (#748). */
function edgeBounds(
  key: EdgeKey,
  own: EdgeFields,
  nb: EdgeFields | undefined,
  carried: boolean,
  coreSeconds: number,
  maxSeconds: number
): [number, number] {
  if (key === 'end') {
    const limit = nb === undefined ? Infinity : carried ? nb.end : nb.start;
    return [own.start, Math.min(limit, Math.max(maxSeconds, coreSeconds))];
  }
  const limit = nb === undefined ? -Infinity : carried ? nb.start : nb.end;
  return [limit, own.end];
}

/**
 * The dragged edge and the neighbour edge that meets it. The dragged edge
 * becomes one whole tick, shared with a neighbour it carried so the two meet
 * exactly (#747); with a neighbour it did not carry, the tick rounds toward
 * the dragged annotation instead of crossing the neighbour. See `edgeBounds`.
 * In a seconds run this applies only when a tick is involved: a tick-based
 * neighbour the result carried, or a dragged annotation that the page made
 * tick-based during the drag. A seconds-based dragged end then also gets the
 * clamp min(edge, max(maxSeconds, core result)).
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
  const [lo, hi] = edgeBounds(key, own, nbFields, carried, coreSeconds, args.maxSeconds);
  const tick = pickTick(toTicks(result, args), lo, hi, args.convert.ticksToSeconds);
  const tickSeconds = args.convert.ticksToSeconds(tick);
  const seconds =
    key === 'end' && !isTickBased(dragged)
      ? Math.min(tickSeconds, Math.max(args.maxSeconds, coreSeconds))
      : tickSeconds;

  const next = new Map(edges);
  next.set(args.draggedId, withEdge(own, key, tick, seconds, isTickBased(dragged)));
  if (carried && nbNow && nbFields) {
    next.set(nbNow.id, withEdge(nbFields, meetKey, tick, seconds, isTickBased(nbNow)));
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
 * and a neighbour edge it carried share one tick and meet exactly (#747); see
 * `settleDraggedEdge`. Returns `current` when nothing differs.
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
