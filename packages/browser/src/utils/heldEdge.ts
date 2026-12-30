import { AutoScroller, type Draggable } from '@dnd-kit/dom';
import type { Hold } from '../providerInternals/hold';
import { viewOfPress } from './viewOfPress';

/** A trim handle or an annotation's edge: not a whole clip or annotation, nor a track. */
export function isEdge(data: unknown): boolean {
  const { boundary, annotationId, edge } = (data ?? {}) as Record<string, unknown>;
  return Boolean(boundary || (annotationId && edge));
}

/** The auto-scrollers switched off here, not by the app. */
const switchedOff = new WeakSet<AutoScroller>();

/**
 * Called at each press. dnd-kit scrolls the view while something is dragged near
 * its border, which suits a clip: it stays under the pointer. An edge moves by how
 * far the pointer moved, so it would run away from it.
 *
 * Switched on again by the next press on something else, not at the end of the
 * drag: `dragend` comes while dnd-kit still counts the drag as running. A drag that
 * is not started through `useDragSensors` straight after one of an edge has it off.
 */
export function scrollAtBorderUnlessEdge(source: Draggable): void {
  const autoScroller = source.manager?.registry.plugins.get(AutoScroller);
  if (!autoScroller) return;
  if (!isEdge(source.data)) {
    if (switchedOff.delete(autoScroller)) autoScroller.enable();
  } else if (!autoScroller.disabled) {
    autoScroller.disable();
    switchedOff.add(autoScroller);
  }
}

/**
 * Holds automatic scroll from `press`, on an edge, until the edge is let go: with
 * the pointer's release, or before it with the end of its drag (Escape, a zoom
 * that cancels it).
 */
export function holdScrollWhilePressed(press: PointerEvent, source: Draggable, hold: Hold): void {
  const view = viewOfPress(press);
  const { manager } = source;
  if (!view || !manager) return;
  const end = hold.begin();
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
  // A release that was not heard: a move with no button down, or the next press.
  // (Not this press itself: its capture on the window is over.) A second finger is
  // not a primary pointer.
  const onMove = (event: PointerEvent) => event.buttons === 0 && onUp(event);
  view.addEventListener('pointermove', onMove, options);
  const onDown = (event: PointerEvent) => event.isPrimary && letGo();
  view.addEventListener('pointerdown', onDown, options);
  // A pop-out that closes tells nothing after this.
  view.addEventListener('pagehide', letGo, options);
}
