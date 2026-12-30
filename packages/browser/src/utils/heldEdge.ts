import type { Draggable } from '@dnd-kit/dom';

/** A trim handle or an annotation's edge: not a clip, nor a track. */
export function isEdge(data: unknown): boolean {
  if (typeof data !== 'object' || data === null) return false;
  return 'annotationId' in data || ('boundary' in data && Boolean(data.boundary));
}

/**
 * Calls `end` once, when an edge pressed with `press` is not held any more: with
 * the pointer's release, or before it with the end of its drag (Escape, a zoom
 * that cancels it).
 */
export function whenEdgeIsLetGo(press: PointerEvent, source: Draggable, end: () => void): void {
  const target = press.target;
  const view = target instanceof Node ? target.ownerDocument?.defaultView : null;
  const { manager } = source;
  if (!view || !manager) {
    end();
    return;
  }
  const listeners = new AbortController();
  const options = { capture: true, signal: listeners.signal };
  const letGo = () => {
    listeners.abort();
    unsubscribe();
    end();
  };
  const unsubscribe = manager.monitor.addEventListener('dragend', letGo);
  const onUp = (event: PointerEvent) => event.pointerId === press.pointerId && letGo();
  view.addEventListener('pointerup', onUp, options);
  view.addEventListener('pointercancel', onUp, options);
  // The next press: this one's release was never heard. (Not this press itself: its
  // capture on the window is over.) A second finger is not a primary pointer.
  const onDown = (event: PointerEvent) => event.isPrimary && letGo();
  view.addEventListener('pointerdown', onDown, options);
}
