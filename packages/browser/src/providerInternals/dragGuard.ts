import type { RefObject } from 'react';
import { createHold, type Hold } from './hold';

/**
 * The drags in progress, during which undo and redo do nothing (#848): a clip
 * move, a clip trim, a track-reorder drag. One per `WebAudioProvider`, which
 * owns it; the drag handlers begin and end it, `undo` / `redo` read it.
 *
 * Not React state: nothing re-renders when a drag starts or ends, and the
 * drag does not change `canUndo` / `canRedo` (an Undo button stays enabled;
 * pressing it does nothing).
 */
export interface DragGuard extends Hold {
  /**
   * True while a zoom that was asked for is not drawn yet (it is a transition):
   * a clip let go meanwhile was measured in pixels of the old zoom, and is put
   * back, as one held when the new zoom is drawn. `drawn` in samples per pixel.
   */
  isZooming(drawn: number): boolean;
}

/** `askedZoom`: the zoom outside render, where the provider has one. */
export function createDragGuard(askedZoom?: RefObject<number>): DragGuard {
  const drags = createHold();
  return {
    begin: drags.begin,
    get active() {
      return drags.active;
    },
    isZooming: (drawn) => askedZoom !== undefined && askedZoom.current !== drawn,
  };
}
