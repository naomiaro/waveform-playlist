import { useEffect, useState } from 'react';
import { shouldUpdateViewport } from '@waveform-playlist/core';
import type { useDraggable } from '@dnd-kit/react';
import { onTimelineWay, timelineWay } from '../utils/dragOnTimeline';

/**
 * Where a clip that dnd-kit moves is on the timeline, in pixels, for what decides which
 * canvases of it are in view: its own `left` is still that of before the drag, and after
 * a long scroll all of them would be out of view. In steps of the view's own scroll
 * (core's `shouldUpdateViewport`), which the drawn margin beside the view covers.
 */
export function useDrawnLeft(
  left: number,
  draggable: ReturnType<typeof useDraggable>['draggable'],
  isMoving: boolean
): number {
  const [moved, setMoved] = useState<{ from: number; way: number } | null>(null);

  useEffect(() => {
    const drag = isMoving ? draggable.manager?.dragOperation : undefined;
    if (!drag) return undefined;
    let drawn = 0;
    const stop = onTimelineWay(drag, () => {
      const way = timelineWay(drag);
      if (!shouldUpdateViewport(drawn, way)) return;
      drawn = way;
      setMoved({ from: left, way });
    });
    return () => {
      stop();
      setMoved(null);
    };
  }, [draggable, isMoving, left]);

  // A dropped clip has its new `left` some renders before its drag is over.
  return moved?.from === left ? left + moved.way : left;
}
