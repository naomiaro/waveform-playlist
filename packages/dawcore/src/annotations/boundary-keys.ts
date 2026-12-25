/**
 * `<daw-annotation-track>`'s `moveStartBoundary` / `moveEndBoundary` (and the
 * boundary keys): the core's boundary math over the store's list as it is now,
 * and the one store write that applies it (#983). Internal.
 */
import {
  ANNOTATION_LINK_THRESHOLD_TICKS,
  annotationMinDurationTicks,
  applyAnnotationBounds,
  isTickBasedAnnotation as isTickBased,
  updateAnnotationBoundaries,
} from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import { edgeChangedIds, mergeBoundaryEdges, tickSpaceData } from './boundary-merge';
import type { EdgeConverters, EdgeUnit } from './boundary-merge';

/** A store write: the next list from `current` alone (a flush runs before it, never inside). */
type ListWrite = (current: readonly AnnotationData[]) => readonly AnnotationData[];

/** What an editor gives for tempo conversion; any of it may be missing. */
interface TempoSource {
  _annotationSecondsToTicks?: unknown;
  _annotationTicksToSeconds?: unknown;
  _hasAnnotationTempo?: unknown;
}

/** The host editor's tempo conversions; null for an editor not defined yet, or without a tempo. */
export function editorConverters(editor: TempoSource | null): EdgeConverters | null {
  if (editor?._hasAnnotationTempo === false) return null;
  const toTicks = editor?._annotationSecondsToTicks;
  const toSeconds = editor?._annotationTicksToSeconds;
  if (typeof toTicks !== 'function' || typeof toSeconds !== 'function') return null;
  return {
    ticksToSeconds: (ticks) => toSeconds.call(editor, ticks) as number,
    secondsToTicks: (seconds) => toTicks.call(editor, seconds) as number,
  };
}

interface BoundaryKey {
  /** The store's list, read (flushed) before the key. */
  list: readonly AnnotationData[];
  index: number;
  isStart: boolean;
  deltaMs: number;
  linkEndpoints: boolean;
  /** The editor's tempo; null outside an editor. */
  convert: EdgeConverters | null;
  ppqn: number;
}

/** The write that merges the edges the results moved (`mergeBoundaryEdges`). */
function mergeWrite(
  key: BoundaryKey,
  /** `key.list` in `unit`: what `results` were computed over. */
  snapshot: readonly AnnotationData[],
  results: readonly AnnotationData[],
  unit: EdgeUnit,
  convert: EdgeConverters
): ListWrite {
  return (current) =>
    mergeBoundaryEdges({
      current,
      base: snapshot,
      results,
      draggedId: key.list[key.index].id,
      draggedEdge: key.isStart ? 'start' : 'end',
      unit,
      convert,
      origin: key.list,
    });
}

/** Tick space: neighbours converted in; the ms delta converted at the
 *  edge's local tempo (correct under variable-tempo callbacks). */
function tickKeyWrite(key: BoundaryKey, convert: EdgeConverters): ListWrite {
  const { list, index, isStart, deltaMs } = key;
  const snapshot = list.map(tickSpaceData);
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
      // The timeline has no end (#851).
      duration: Infinity,
      linkEndpoints: key.linkEndpoints,
    },
    {
      linkThreshold: ANNOTATION_LINK_THRESHOLD_TICKS,
      minDuration: annotationMinDurationTicks(key.ppqn),
      // Ticks have no limit of their own: the store judges their seconds (#1141).
      endLimit: Infinity,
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
    duration: Infinity,
    linkEndpoints: key.linkEndpoints,
  });
  if (key.convert) return mergeWrite(key, list, results, 'seconds', key.convert);
  // No editor, no tempo: the moved seconds alone (a tick stays as it is).
  const moved = new Set(edgeChangedIds(list, results));
  const changes = results.filter((r) => moved.has(r.id));
  return (current) => applyAnnotationBounds(current, changes);
}

/**
 * The store write of one boundary key; null for a tick-based annotation with
 * no editor tempo (nothing converts the milliseconds to ticks).
 */
export function boundaryKeyWrite(key: BoundaryKey): ListWrite | null {
  const active = key.list[key.index];
  if (!isTickBased(active)) return secondsKeyWrite(key);
  return key.convert ? tickKeyWrite(key, key.convert) : null;
}
