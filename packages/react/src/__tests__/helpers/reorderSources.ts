import type { DragDropManager, Draggable } from '@dnd-kit/dom';
import type { TrackReorderData } from '../../utils/clipDragData';

/** The reorder handles of a track that dnd-kit knows, in the order they were mounted: one per view. */
export function reorderSources(
  manager: Pick<DragDropManager, 'registry'>,
  trackId: string
): Draggable[] {
  return [...manager.registry.draggables].filter(({ data }) => {
    const { kind, trackId: of } = data as Partial<TrackReorderData>;
    return kind === 'track-reorder' && of === trackId;
  });
}
