import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useDragDropManager } from '@dnd-kit/react';

type DragManager = NonNullable<ReturnType<typeof useDragDropManager>>;

const cancelDrag = (manager: DragManager) => {
  if (!manager.dragOperation.status.idle) manager.actions.stop({ canceled: true });
};

/** The renderers that stand in for a provider's own while a drag is cancelled. */
const standIns = new WeakSet<DragManager['renderer']>();

/**
 * Cancels the drag without waiting for React: dnd-kit ends one after the next render of
 * its provider, which has none while React hides it (`Activity`). The drag, and
 * the grabbing cursor over the page, would last until it is shown again.
 * More than one part of the page can ask in one commit; the first one's stop holds.
 */
export function cancelDragWithoutRender(manager: DragManager): void {
  const { renderer } = manager;
  if (standIns.has(renderer)) return;
  const drawn = Promise.resolve();
  const standIn = { rendering: drawn };
  standIns.add(standIn);
  manager.renderer = standIn;
  cancelDrag(manager);
  // dnd-kit asks twice: now, and in its callback, which was added before this one.
  void drawn.then(() => {
    manager.renderer = renderer;
  });
}

/**
 * A clip held by the pointer in this view is let go as with Escape when the clips
 * stop being editable here: `enabled` off, or the view removed or hidden by React,
 * which runs the same cleanup. Clip editing is switched on per part of the tree
 * (`ClipInteractionOptions`), so the view asks and not the provider of the drag.
 */
export function useClipDragsOfView(viewRef: RefObject<HTMLElement | null>, enabled: boolean): void {
  const manager = useDragDropManager();
  // Asked at the start: the handle can be out of the page when the drag is cancelled.
  const isHeldHereRef = useRef(false);

  // The view goes, or is hidden. Before the effect below, so that its cleanup is the first.
  useLayoutEffect(() => {
    if (!manager) return;
    return () => {
      if (isHeldHereRef.current) cancelDragWithoutRender(manager);
    };
  }, [manager]);

  useLayoutEffect(() => {
    if (!manager) return;
    const view = viewRef.current;
    const stopListening = manager.monitor.addEventListener('beforedragstart', (event) => {
      const { source } = event.operation;
      // Switched off between the press and its first move.
      if (source?.disabled) event.preventDefault();
      isHeldHereRef.current = !!source?.element && !!view?.contains(source.element);
    });
    return () => {
      stopListening();
      if (isHeldHereRef.current) cancelDrag(manager);
    };
  }, [manager, viewRef, enabled]);
}
