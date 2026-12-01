/**
 * `<daw-annotation-track>`'s `moveStartBoundary` / `moveEndBoundary` (and the
 * boundary keys): the core's boundary math over the store's list as it is now,
 * and the one store write that applies it (#983, spec "Edits made by the
 * library"). Internal.
 */
import {
  ANNOTATION_LINK_THRESHOLD_TICKS,
  annotationMinDurationTicks,
  updateAnnotationBoundaries,
} from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import { edgeChangedIds, mergeBoundaryEdges, tickSpaceData } from './boundary-merge';
import type { EdgeConverters, EdgeUnit } from './boundary-merge';

/** A store write: the next list from `current` alone (spec "The flush"). */
export type ListWrite = (current: readonly AnnotationData[]) => readonly AnnotationData[];

/** What an editor gives for tempo conversion; any of it may be missing. */
interface TempoSource {
  _secondsToTicks?: unknown;
  _ticksToSeconds?: unknown;
}

/** The host editor's tempo conversions; null for an editor not defined yet. */
export function editorConverters(editor: TempoSource | null): EdgeConverters | null {
  const toTicks = editor?._secondsToTicks;
  const toSeconds = editor?._ticksToSeconds;
  if (typeof toTicks !== 'function' || typeof toSeconds !== 'function') return null;
  return {
    ticksToSeconds: (ticks) => toSeconds.call(editor, ticks) as number,
    secondsToTicks: (seconds) => toTicks.call(editor, seconds) as number,
  };
}

export interface BoundaryKey {
  /** The store's list, read (flushed) before the key. */
  list: readonly AnnotationData[];
  index: number;
  isStart: boolean;
  deltaMs: number;
  linkEndpoints: boolean;
  /** The timeline's end in seconds (`Infinity` for none). */
  maxSeconds: number;
  /** The editor's tempo; null outside an editor. */
  convert: EdgeConverters | null;
  ppqn: number;
}

/** `current` with the seconds of the `moved` ids from `results`; `current` when none differ. */
function mergeSecondsOnly(
  current: readonly AnnotationData[],
  results: readonly AnnotationData[],
  moved: ReadonlySet<string>
): readonly AnnotationData[] {
  const byId = new Map(results.filter((r) => moved.has(r.id)).map((r) => [r.id, r]));
  const next = current.map((a) => {
    const r = byId.get(a.id);
    return r && (r.start !== a.start || r.end !== a.end) ? { ...a, start: r.start, end: r.end } : a;
  });
  return next.some((a, i) => a !== current[i]) ? next : current;
}

/** Task 4's merge of the edges the results moved. */
function mergeWrite(
  key: BoundaryKey,
  snapshot: readonly AnnotationData[],
  results: readonly AnnotationData[],
  unit: EdgeUnit,
  convert: EdgeConverters
): ListWrite {
  const touched = new Set(edgeChangedIds(snapshot, results));
  return (current) =>
    mergeBoundaryEdges({
      current,
      snapshot,
      results,
      touched,
      draggedId: key.list[key.index].id,
      draggedEdge: key.isStart ? 'start' : 'end',
      unit,
      convert,
      maxSeconds: key.maxSeconds,
      origin: key.list,
    });
}

/** Tick space: neighbours converted in; the ms delta converted at the
 *  edge's local tempo (correct under variable-tempo callbacks). */
function tickKeyWrite(key: BoundaryKey, convert: EdgeConverters): ListWrite {
  const { list, index, isStart, deltaMs, maxSeconds } = key;
  const snapshot = list.map((a) => tickSpaceData(a, convert));
  const edgeTick = isStart ? snapshot[index].start : snapshot[index].end;
  const edgeSeconds = convert.ticksToSeconds(edgeTick);
  const deltaTicks =
    convert.secondsToTicks(edgeSeconds + deltaMs / 1000) - convert.secondsToTicks(edgeSeconds);
  const results = updateAnnotationBoundaries(
    {
      annotationIndex: index,
      newTime: edgeTick + deltaTicks,
      isDraggingStart: isStart,
      annotations: snapshot,
      duration: maxSeconds === Infinity ? Infinity : convert.secondsToTicks(maxSeconds),
      linkEndpoints: key.linkEndpoints,
    },
    {
      linkThreshold: ANNOTATION_LINK_THRESHOLD_TICKS,
      minDuration: annotationMinDurationTicks(key.ppqn),
    }
  );
  return mergeWrite(key, snapshot, results, 'ticks', convert);
}

function secondsKeyWrite(key: BoundaryKey): ListWrite {
  const { list, index, isStart, deltaMs } = key;
  const value = isStart ? list[index].start : list[index].end;
  const results = updateAnnotationBoundaries({
    annotationIndex: index,
    newTime: value + deltaMs / 1000,
    isDraggingStart: isStart,
    annotations: [...list],
    duration: key.maxSeconds,
    linkEndpoints: key.linkEndpoints,
  });
  if (key.convert) return mergeWrite(key, list, results, 'seconds', key.convert);
  // No editor, no tempo: the moved seconds alone (a tick stays as it is).
  const moved = new Set(edgeChangedIds(list, results));
  return (current) => mergeSecondsOnly(current, results, moved);
}

/**
 * The store write of one boundary key; null for a tick-based annotation with
 * no editor tempo (nothing converts the milliseconds to ticks).
 */
export function boundaryKeyWrite(key: BoundaryKey): ListWrite | null {
  const active = key.list[key.index];
  if (active.startTick == null || active.endTick == null) return secondsKeyWrite(key);
  return key.convert ? tickKeyWrite(key, key.convert) : null;
}
