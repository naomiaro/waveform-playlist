import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import { holdFocus } from '@waveform-playlist/core';

/**
 * Keeps the focus in a dragged element through the drop (#1256). dnd-kit
 * moves the element in the DOM, outside React: its Feedback plugin replaces
 * the placeholder with it at the end of a drag, dropped or cancelled. Taken
 * out of the document for a moment, the element loses the focus of what is in
 * it, to `<body>`. React does not put it back, since it did not make the move.
 * A dragged track (`useTrackReorderHandle`) loses it too: React moves the slot.
 *
 * Give it the element dnd-kit moves and the draggable's `isDragSource`, which
 * ends after dnd-kit's last move. The focus goes back only when it is nowhere
 * by then: one the page has moved meanwhile stays. It goes back in the effect
 * that finds the drag over and not in a cleanup: StrictMode runs the effects of
 * an element React has moved again in the commit of the drop, where the element
 * is not displayed yet and `focus()` does nothing.
 */
export function useFocusKeptThroughDrag(
  elementRef: RefObject<Element | null> | undefined,
  isDragSource: boolean
): void {
  const giveBackRef = useRef<(() => void) | null>(null);
  const isGoneRef = useRef(false);

  // Gone, or hidden by React: the drag ends with it, and the focus stays where it
  // is when the element is shown again. In StrictMode's re-run it is back at once.
  useEffect(() => {
    isGoneRef.current = false;
    return () => {
      isGoneRef.current = true;
      queueMicrotask(() => {
        if (isGoneRef.current) giveBackRef.current = null;
      });
    };
  }, []);

  useEffect(() => {
    if (!isDragSource) {
      giveBackRef.current?.();
      giveBackRef.current = null;
      return;
    }
    const element = elementRef?.current;
    if (!element) return;
    giveBackRef.current ??= holdFocus(element.ownerDocument, (el) => el === element);
  }, [elementRef, isDragSource]);
}
