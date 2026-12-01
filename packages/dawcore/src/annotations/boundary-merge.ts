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

const EDGE_KEYS = ['start', 'end', 'startTick', 'endTick'] as const;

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

/** 'ticks' unit: a tick-based annotation gets rounded ticks and their seconds;
 *  a seconds-based one gets its tick-space result converted to seconds. */
function tickUnitEdges(
  current: AnnotationData,
  result: AnnotationData,
  convert: EdgeConverters
): EdgeFields {
  if (!isTickBased(current)) {
    return { start: convert.ticksToSeconds(result.start), end: convert.ticksToSeconds(result.end) };
  }
  const startTick = Math.round(result.start);
  const endTick = Math.round(result.end);
  return {
    startTick,
    start: convert.ticksToSeconds(startTick),
    endTick,
    end: convert.ticksToSeconds(endTick),
  };
}

/** One edge of a tick-based annotation in a seconds run: the snapshot's tick
 *  and seconds when the result left the edge where it was, else the result
 *  converted to a whole tick and that tick's seconds. */
function tickEdge(
  resultSeconds: number,
  snapSeconds: number,
  snapTick: number | undefined,
  convert: EdgeConverters
): { tick: number; seconds: number } {
  if (resultSeconds === snapSeconds && snapTick != null) {
    return { tick: snapTick, seconds: snapSeconds };
  }
  const tick = Math.round(convert.secondsToTicks(resultSeconds));
  return { tick, seconds: convert.ticksToSeconds(tick) };
}

/** 'seconds' unit: a seconds-based annotation gets the result; a tick-based
 *  one (a linked neighbour) gets whole ticks and their seconds. */
function secondsUnitEdges(
  current: AnnotationData,
  snap: AnnotationData,
  result: AnnotationData,
  convert: EdgeConverters
): EdgeFields {
  if (!isTickBased(current)) return { start: result.start, end: result.end };
  const start = tickEdge(result.start, snap.start, snap.startTick, convert);
  const end = tickEdge(result.end, snap.end, snap.endTick, convert);
  return { startTick: start.tick, start: start.seconds, endTick: end.tick, end: end.seconds };
}

interface MergeArgs {
  current: readonly AnnotationData[];
  snapshot: readonly AnnotationData[];
  results: readonly AnnotationData[];
  touched: ReadonlySet<string>;
  draggedId: string;
  draggedEdge: 'start' | 'end';
  unit: EdgeUnit;
  convert: EdgeConverters;
  maxSeconds: number;
}

/** The seconds of a tick-based neighbour's edge that meets the dragged edge,
 *  when the result moved that edge; else undefined. */
function movedTickNeighbourEdge(
  edges: ReadonlyMap<string, EdgeFields>,
  args: MergeArgs,
  index: number,
  currentById: ById,
  snapById: ById
): number | undefined {
  const neighbour = args.results[args.draggedEdge === 'end' ? index + 1 : index - 1];
  if (!neighbour) return undefined;
  const current = currentById.get(neighbour.id);
  const snap = snapById.get(neighbour.id);
  const written = edges.get(neighbour.id);
  const meetKey = args.draggedEdge === 'end' ? 'start' : 'end';
  if (!current || !isTickBased(current) || !snap || !written) return undefined;
  return neighbour[meetKey] !== snap[meetKey] ? written[meetKey] : undefined;
}

/**
 * 'seconds' unit: the dragged edge meets a tick-based neighbour the result
 * moved at the neighbour's whole-tick seconds (#747: otherwise up to half a
 * tick apart), then the timeline clamp `maxSeconds` applies. Returns a new
 * map with the dragged annotation's fields replaced, or the same map.
 */
function meetDraggedEdge(
  edges: ReadonlyMap<string, EdgeFields>,
  args: MergeArgs,
  currentById: ById,
  snapById: ById
): ReadonlyMap<string, EdgeFields> {
  const { results, draggedId, draggedEdge, maxSeconds } = args;
  const dragged = currentById.get(draggedId);
  const index = results.findIndex((r) => r.id === draggedId);
  if (!dragged || isTickBased(dragged) || index === -1) return edges;
  const met = movedTickNeighbourEdge(edges, args, index, currentById, snapById);
  const own = edges.get(draggedId);
  if (met === undefined && !own) return edges;
  const base = own ?? { start: results[index].start, end: results[index].end };
  const edge = Math.min(met ?? base[draggedEdge], maxSeconds);
  return new Map(edges).set(draggedId, { ...base, [draggedEdge]: edge });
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
 * (tick space for 'ticks', as `tickSpaceData` builds it). Writes, for each id in
 * `touched` or changed by `results` against `snapshot`, only the edge fields
 * that differ from `current`; every other field and annotation is kept.
 * A tick-based annotation gets rounded ticks + derived seconds; a seconds-based
 * one gets seconds. In 'seconds' unit, a tick-based neighbour that the result
 * moved gets ticks = round(secondsToTicks(edge)) and the DRAGGED edge is set
 * to ticksToSeconds of that tick, so the two edges meet exactly; the timeline
 * clamp `maxSeconds` is applied after. An edge of a tick-based annotation that
 * the result left where the snapshot had it gets the snapshot's tick and
 * seconds back. An id the current list no longer holds is skipped.
 * Returns `current` when nothing differs.
 */
export function mergeBoundaryEdges(args: MergeArgs): readonly AnnotationData[] {
  const { current, snapshot, results, touched, unit, convert } = args;
  const ids = new Set([...touched, ...edgeChangedIds(snapshot, results)]);
  const currentById = new Map(current.map((a) => [a.id, a]));
  const snapById = new Map(snapshot.map((a) => [a.id, a]));
  const computed = new Map<string, EdgeFields>();
  for (const result of results) {
    const was = currentById.get(result.id);
    const snap = snapById.get(result.id);
    if (!ids.has(result.id) || !was || !snap) continue;
    computed.set(
      result.id,
      unit === 'ticks'
        ? tickUnitEdges(was, result, convert)
        : secondsUnitEdges(was, snap, result, convert)
    );
  }
  const edges =
    unit === 'seconds' ? meetDraggedEdge(computed, args, currentById, snapById) : computed;
  const next = current.map((a) => withEdges(a, edges.get(a.id)));
  return next.some((a, i) => a !== current[i]) ? next : current;
}
