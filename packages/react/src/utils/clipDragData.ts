import type { TrackId } from '@waveform-playlist/core';

/**
 * The track a clip's drag data names, for everything that reads the data: the
 * drag handlers, the collision modifier, the watch for outside changes and
 * the track selection. All four must name the same track, or one clip is
 * moved by a transform that was bounded by another's neighbours.
 *
 * By id when the data has one: `trackIndex` is the row the clip was drawn
 * in, which the arrangement may have reordered since. An id that names no
 * track finds none. The row is read only for data without an id
 * (a `Clip` drawn without a `trackId`, or an app's own drag
 * source).
 */
export function trackOfDragData<T extends { id: string }>(
  tracks: readonly T[],
  data: { trackId?: TrackId; trackIndex?: number }
): T | undefined {
  if (data.trackId !== undefined) return tracks.find((track) => track.id === data.trackId);
  return data.trackIndex === undefined ? undefined : tracks[data.trackIndex];
}

/** The `data` of a dragged track: `useClipDragHandlers` tells it from a clip by its kind. */
export interface TrackReorderData {
  kind: 'track-reorder';
  trackId: TrackId;
}
