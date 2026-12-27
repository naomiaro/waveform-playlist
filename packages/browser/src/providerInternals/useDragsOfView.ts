import { useCallback, useLayoutEffect, type RefObject } from 'react';
import { useDragDropManager } from '@dnd-kit/react';
import { useCancelOnZoom } from './dragOutdated';

/**
 * What is held by the pointer in this view is let go as with Escape when it stops
 * being editable here: `enabled` off, or the view removed or hidden by React, which
 * runs the same cleanup. Clip editing is switched on per part of the tree
 * (`ClipInteractionOptions`), so the view asks and not the provider of the drag.
 * Without a `viewRef`, every drag of the provider is the view's.
 */
export function useDragsOfView(enabled: boolean, viewRef?: RefObject<HTMLElement | null>): void {
  const manager = useDragDropManager();
  useLayoutEffect(() => {
    if (!manager) return;
    const view = viewRef?.current;
    // Asked at the start: the handle can be out of the page when the drag is cancelled.
    let isHeldHere = false;
    const stopListening = manager.monitor.addEventListener('beforedragstart', (event) => {
      const { source } = event.operation;
      // Switched off between the press and its first move.
      if (source?.disabled) event.preventDefault();
      isHeldHere = viewRef === undefined || (!!source?.element && !!view?.contains(source.element));
    });
    return () => {
      stopListening();
      if (!isHeldHere || manager.dragOperation.status.idle) return;
      manager.actions.stop({ canceled: true });
    };
  }, [manager, viewRef, enabled]);
}

interface AnnotationDragWatchProps {
  editable: boolean;
  samplesPerPixel: number;
}

/**
 * Inside the lane's `DragDropProvider`: ends @dnd-kit's drag where the drag of an
 * edge is cancelled by `editable` or a zoom. `useAnnotationDragHandlers`, outside of
 * it, has put the edges back; a drag that @dnd-kit still runs keeps the grabbing
 * cursor over the page until the release, which `<daw-editor>` does not.
 */
export function AnnotationDragWatch({ editable, samplesPerPixel }: AnnotationDragWatchProps): null {
  const manager = useDragDropManager();
  useDragsOfView(editable);
  const stop = useCallback(() => {
    if (!manager || manager.dragOperation.status.idle) return;
    manager.actions.stop({ canceled: true });
  }, [manager]);
  useCancelOnZoom(samplesPerPixel, stop);
  return null;
}
