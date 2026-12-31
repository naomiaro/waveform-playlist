import { useEffect } from 'react';
import type { RefObject } from 'react';
import { holdFocus } from '@waveform-playlist/core';

/**
 * Keeps the focus in a dragged element through the drop (#1256). dnd-kit
 * moves the element in the DOM, outside React: its Feedback plugin replaces
 * the placeholder with it at the end of a drag, dropped or cancelled. Taken
 * out of the document for a moment, the element loses the focus of what is in
 * it, to `<body>`. React does not put it back, since it did not make the move.
 * `useTrackReorderHandle` does the same for a dragged track, which React moves.
 *
 * Give it the element dnd-kit moves and the draggable's `isDragSource`, which
 * ends after dnd-kit's last move. The focus goes back only when it is nowhere
 * by then: one the page has moved meanwhile stays.
 */
export function useFocusKeptThroughDrag(
  elementRef: RefObject<Element | null>,
  isDragSource: boolean
): void {
  useEffect(() => {
    const element = elementRef.current;
    if (!isDragSource || !element) return undefined;
    return holdFocus(element.ownerDocument, (el) => el === element) ?? undefined;
  }, [elementRef, isDragSource]);
}
