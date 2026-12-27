import { useLayoutEffect, useRef } from 'react';
import type { DragEndEvent, DragStartEvent } from '@dnd-kit/abstract';
import { isElementShown } from '@waveform-playlist/core';
import type { DragGuard } from './dragGuard';

/**
 * What takes back an edit that is held over the view (a clip or an annotation's
 * edge under the pointer, a clip under a key), as Escape does: `<daw-editor>`
 * has the same rules.
 */

/**
 * Calls `cancel` in the commit that draws another zoom: what is held was measured
 * in pixels of the old one, and is not painted at the new one.
 */
export function useCancelOnZoom(samplesPerPixel: number, cancel: () => void): void {
  const drawnZoomRef = useRef(samplesPerPixel);
  useLayoutEffect(() => {
    if (drawnZoomRef.current === samplesPerPixel) return;
    drawnZoomRef.current = samplesPerPixel;
    cancel();
  }, [samplesPerPixel, cancel]);
}

/** The element of a drag's source: the draggable of `@dnd-kit/dom` has it, the abstract one not. */
export const elementOfDrag = (event: DragStartEvent | DragEndEvent): Element | undefined =>
  (event.operation.source as { element?: Element } | null)?.element;

/**
 * Whether the end of a drag stores nothing: cancelled (Escape, focus loss,
 * unmount), or released where the page has hidden what is held (nobody saw where
 * it would go) or before a zoom that was asked for is drawn. `held` is the element
 * that must be on the screen, `drawnZoom` the provider's zoom there.
 */
export function isCanceledRelease(
  event: DragEndEvent,
  held: Element | undefined,
  dragGuard: DragGuard | null,
  drawnZoom: number | undefined
): boolean {
  if (event.canceled) return true;
  if (held !== undefined && !isElementShown(held)) return true;
  return drawnZoom !== undefined && (dragGuard?.isZooming(drawnZoom) ?? false);
}
