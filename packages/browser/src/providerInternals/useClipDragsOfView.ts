import { useLayoutEffect, type RefObject } from 'react';
import { useDragDropManager } from '@dnd-kit/react';

/**
 * A clip held by the pointer in this view is let go as with Escape when the clips
 * stop being editable here: `enabled` off, or the view removed or hidden by React,
 * which runs the same cleanup. Clip editing is switched on per part of the tree
 * (`ClipInteractionOptions`), so the view asks and not the provider of the drag.
 */
export function useClipDragsOfView(viewRef: RefObject<HTMLElement | null>, enabled: boolean): void {
  const manager = useDragDropManager();
  useLayoutEffect(() => {
    if (!manager) return;
    const view = viewRef.current;
    // Asked at the start: the handle can be out of the page when the drag is cancelled.
    let isHeldHere = false;
    const stopListening = manager.monitor.addEventListener('beforedragstart', (event) => {
      const { source } = event.operation;
      // Switched off between the press and its first move.
      if (source?.disabled) event.preventDefault();
      isHeldHere = !!source?.element && !!view?.contains(source.element);
    });
    return () => {
      stopListening();
      if (!isHeldHere || manager.dragOperation.status.idle) return;
      manager.actions.stop({ canceled: true });
    };
  }, [manager, viewRef, enabled]);
}
