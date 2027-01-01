import { useCallback } from 'react';
import { flushSync } from 'react-dom';
import type { TrackId } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  useArrangement,
  useDragGuardOptional,
  useEditorControls,
} from '../contexts/providerContexts';

/**
 * A reorder drag of the track has started. `cancel` ends the drag as Escape does.
 * Returns its end, to be called once: with the index the track is dropped at, or
 * null for a drag that changes nothing.
 */
export type BeginTrackDrag = (
  trackId: TrackId,
  cancel: () => void
) => (toIndex: number | null) => void;

/** Ids of the tracks in their order, as one value to compare. */
const orderOf = (arrangement: Arrangement): string =>
  JSON.stringify(arrangement.getTracks().map(({ id }) => id));

/**
 * What a reorder drag does to the editor, whichever `DragDropProvider` it runs
 * under: the held handle (`useTrackReorderHandle`) begins and ends it, and
 * nothing else does. `<daw-editor>` has the same rules.
 */
export function useTrackReorderDrag(): BeginTrackDrag {
  const arrangement = useArrangement();
  const dragGuard = useDragGuardOptional();
  const { reorderTrack, setSelectedTrackId, setTrackDragPreview } = useEditorControls();

  return useCallback(
    (trackId, cancel) => {
      // Undo and redo do nothing until the end (#848).
      const endGuard = dragGuard?.begin();
      // A finger's drag sends no press that would select the track.
      setSelectedTrackId(trackId);

      // The drag changes nothing before its end, so another order (a track removed
      // or added, a reorder, an undo of the arrangement's own) comes from elsewhere.
      const order = orderOf(arrangement);
      const isOutdated = () => orderOf(arrangement) !== order;
      const unsubscribe = arrangement.subscribe(() => {
        if (isOutdated()) cancel();
      });

      return (toIndex) => {
        unsubscribe();
        endGuard?.();
        // An `onDragEnd` of the app's that has reordered the tracks: its order stands.
        const isDrop = toIndex !== null && !isOutdated();
        // Drawn before dnd-kit puts the slot down, the new order and the cleared
        // preview in ONE commit: the preview is React state, the order is the
        // arrangement's (`useSyncExternalStore`).
        flushSync(() => {
          setTrackDragPreview(null);
          // The arrangement ignores a move to the place the track has.
          if (isDrop) reorderTrack(trackId, toIndex);
        });
      };
    },
    [arrangement, dragGuard, reorderTrack, setSelectedTrackId, setTrackDragPreview]
  );
}
