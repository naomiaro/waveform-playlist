import { useEffect, useState } from 'react';
import { shouldUpdateViewport } from '@waveform-playlist/core';
import type { useDraggable } from '@dnd-kit/react';
import { isDrawnToSize, onTimelineWay, timelineWay } from '../utils/dragOnTimeline';

interface DrawnLeft {
  /** Where the clip's box is put. */
  readonly left: number;
  /** Where the clip is on the timeline, for what decides which canvases of it are in view. */
  readonly onTimeline: number;
}

/**
 * Where a clip that is dragged is, in pixels of the timeline; its own `left` is still that
 * of before the drag.
 *
 * dnd-kit draws the clip on its way, and only what is in view of it has to follow, or after
 * a long scroll all of its canvases would be out of view: in steps of the view's own
 * scroll (core's `shouldUpdateViewport`), which the drawn margin beside the view covers.
 * In an editor that the page draws larger or smaller dnd-kit leaves the clip alone
 * (`liftsClip`), and its box is put where it goes, at every step.
 */
export function useDrawnLeft(
  left: number,
  draggable: ReturnType<typeof useDraggable>['draggable'],
  isDragged: boolean
): DrawnLeft {
  const [moved, setMoved] = useState<{ from: number; way: number; isBox: boolean } | null>(null);

  useEffect(() => {
    const { manager } = draggable;
    if (!isDragged || !manager) return undefined;
    const ends = new Set<() => void>();
    const follow = () => {
      const drag = manager.dragOperation;
      const isBox = !isDrawnToSize(drag.source);
      let drawn = 0;
      ends.add(
        onTimelineWay(drag, () => {
          const way = timelineWay(drag);
          if (!isBox && !shouldUpdateViewport(drawn, way)) return;
          drawn = way;
          setMoved({ from: left, way, isBox });
        })
      );
    };
    // dnd-kit names what is dragged some renders before the drag begins.
    if (manager.dragOperation.status.dragging) follow();
    else ends.add(manager.monitor.addEventListener('dragstart', follow));
    return () => {
      ends.forEach((end) => end());
      setMoved(null);
    };
  }, [draggable, isDragged, left]);

  // A dropped clip has its new `left` some renders before its drag is over.
  if (moved?.from !== left) return { left, onTimeline: left };
  const onTimeline = left + moved.way;
  return { left: moved.isBox ? onTimeline : left, onTimeline };
}
