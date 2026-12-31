/**
 * The geometry of a track reorder drag, for both editors: where the dragged
 * track would be dropped, and where every row is drawn meanwhile. The drawn
 * places are those of the new order, so a preview shows each row where the
 * drop puts it, whatever the heights of the rows are.
 */
import type { TrackId } from './ids';

/**
 * The tracks with the previewed one moved to `toIndex` (clamped to the list).
 * The same array when there is nothing to do: no preview, an id that is not in
 * the list, or an index that does not change the order.
 */
export function applyTrackOrderPreview<T extends { readonly id: string }>(
  tracks: readonly T[],
  preview: { readonly trackId: TrackId; readonly toIndex: number } | null
): readonly T[] {
  if (!preview) return tracks;
  const fromIndex = tracks.findIndex((t) => t.id === preview.trackId);
  if (fromIndex === -1) return tracks;
  const toIndex = Math.max(0, Math.min(tracks.length - 1, preview.toIndex));
  if (toIndex === fromIndex) return tracks;
  const next = tracks.slice();
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export interface TrackLayout {
  /** Each row's top, from the top of the first row. */
  topById: Map<string, number>;
  totalHeight: number;
}

/**
 * The rows one below the other in the given order. An id with no height in
 * `heightById` takes no room.
 */
export function computeTrackLayout(
  orderedIds: readonly TrackId[],
  heightById: ReadonlyMap<string, number>
): TrackLayout {
  const topById = new Map<string, number>();
  let top = 0;
  for (const id of orderedIds) {
    topById.set(id, top);
    top += heightById.get(id) ?? 0;
  }
  return { topById, totalHeight: top };
}

/**
 * How far the point that picks the drop place is from the pointer: 0 for a
 * press in the dragged row (the pointer itself), else the way to the row's
 * centre (a grip may be anywhere on the page).
 */
export function trackDragAnchorOffset(pressY: number, rowTop: number, rowHeight: number): number {
  // WebKit gives whole pixels: a press on a row that starts at 114.75 is at 114.
  const isInRow = pressY > rowTop - 1 && pressY < rowTop + rowHeight + 1;
  return isInRow ? 0 : rowTop + rowHeight / 2 - pressY;
}

/**
 * The index the dragged track gets on a drop: it takes the place of the
 * furthest row whose middle the anchor has reached.
 *
 * @param heights The rows' heights in the order before the drag.
 * @param fromIndex The dragged row's index in that order.
 * @param anchorY The anchor, from the top of the first row as it is without
 *   the preview.
 */
export function trackDropIndex(
  heights: readonly number[],
  fromIndex: number,
  anchorY: number
): number {
  let target = fromIndex;
  let top = 0;
  for (const [index, height] of heights.entries()) {
    const middle = top + height / 2;
    if (index < fromIndex && anchorY <= middle) return index;
    if (index > fromIndex && anchorY >= middle) target = index;
    top += height;
  }
  return target;
}
