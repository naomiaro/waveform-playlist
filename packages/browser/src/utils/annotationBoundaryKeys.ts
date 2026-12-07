import { updateAnnotationBoundaries, type AnnotationData } from '@waveform-playlist/core';

/** `list` itself when no bound changed, so an update with it tells nobody. */
function unlessUnchanged(
  list: readonly AnnotationData[],
  updated: readonly AnnotationData[]
): readonly AnnotationData[] {
  const same = updated.every((a, i) => a.start === list[i].start && a.end === list[i].end);
  return same ? list : updated;
}

/**
 * Move the start of `list[index]` by `delta` seconds, as the `[` and `]` keys
 * do. The rules are core's `updateAnnotationBoundaries`, the ones an edge drag
 * follows (#748). Clamped to 0 and to the
 * minimum duration before the end; with linked endpoints the touching
 * previous end moves with it and stops at that annotation's minimum duration;
 * otherwise the previous annotation's end is a hard stop.
 * Returns a new list, or `list` itself when nothing moved.
 */
export function moveAnnotationStart(
  list: readonly AnnotationData[],
  index: number,
  delta: number,
  { linkEndpoints }: { linkEndpoints: boolean }
): readonly AnnotationData[] {
  const updated = updateAnnotationBoundaries({
    annotationIndex: index,
    newTime: list[index].start + delta,
    isDraggingStart: true,
    annotations: list,
    duration: Infinity,
    linkEndpoints,
  });
  return unlessUnchanged(list, updated);
}

/**
 * Move the end of `list[index]` by `delta` seconds, as the `{` and `}` keys
 * do, by the same rules: clamped to `duration` (`Infinity` from
 * `<KeyboardShortcuts>`: the multitrack timeline has no end), then to the
 * minimum duration after the start, then to the last time below 2^22 s, the
 * limit of an annotation's times (#1141), and never below the start; with linked endpoints the touching next start moves with it
 * and stops at that annotation's minimum duration; otherwise the next
 * annotation's start is a hard stop. Returns a new list, or `list` itself
 * when nothing moved.
 */
export function moveAnnotationEnd(
  list: readonly AnnotationData[],
  index: number,
  delta: number,
  { linkEndpoints, duration }: { linkEndpoints: boolean; duration: number }
): readonly AnnotationData[] {
  const updated = updateAnnotationBoundaries({
    annotationIndex: index,
    newTime: list[index].end + delta,
    isDraggingStart: false,
    annotations: list,
    duration,
    linkEndpoints,
  });
  return unlessUnchanged(list, updated);
}
