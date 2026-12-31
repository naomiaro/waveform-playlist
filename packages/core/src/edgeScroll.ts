/**
 * The scroll while something is dragged near the edge of what is shown, for
 * both editors. The rule is that of dnd-kit's `AutoScroller`, which the React
 * editor drags with and which it gives these numbers to; `<daw-editor>` calls
 * `scrollNearEdge`.
 */
import { drawnParent } from './drawnParent';

/** The part of a scroller's height or width, at each end, in which a drag scrolls it. */
export const EDGE_SCROLL_ZONE = 0.2;

/** Pixels a frame with the pointer at the very edge; it grows from 0 where the zone starts. */
export const EDGE_SCROLL_MAX_STEP = 25;

/** Which ways the pointer has moved since the drag began: up (`start`), down (`end`). */
export interface EdgeScrollMoved {
  readonly start: boolean;
  readonly end: boolean;
}

/**
 * One step up or down, for one frame of a drag with the pointer at `pointerY`
 * (viewport): of the innermost scroller of `element`, itself included, that is
 * not at its end and has the pointer in its zone, else of the page. Only the
 * way the pointer has `moved`: a press in the zone scrolls nothing by itself.
 *
 * @returns Whether something was scrolled.
 */
export function scrollNearEdge(
  element: Element,
  pointerY: number,
  moved: EdgeScrollMoved
): boolean {
  for (const scroller of scrollersOf(element)) {
    const by = stepOf(scroller, pointerY, moved);
    if (by === 0) continue;
    scroller.scrollTop += by;
    return true;
  }
  return false;
}

function stepOf(scroller: Element, pointerY: number, moved: EdgeScrollMoved): number {
  const { start, end } = shownPart(scroller);
  const zone = (end - start) * EDGE_SCROLL_ZONE;
  if (!(zone > 0)) return 0;
  const { scrollTop, clientHeight, scrollHeight } = scroller;
  const before = start + zone - pointerY;
  if (before > 0 && moved.start && scrollTop > 0) return (-EDGE_SCROLL_MAX_STEP * before) / zone;
  const after = pointerY - (end - zone);
  // `scrollTop` has fractions and the two heights have none.
  const isAtEnd = scrollTop + clientHeight >= scrollHeight - 1;
  return after > 0 && moved.end && !isAtEnd ? (EDGE_SCROLL_MAX_STEP * after) / zone : 0;
}

/** Where a scroller is on the screen: the page is the window. */
function shownPart(scroller: Element): { start: number; end: number } {
  if (scroller === scroller.ownerDocument.scrollingElement) {
    return { start: 0, end: scroller.clientHeight };
  }
  const { top, bottom } = scroller.getBoundingClientRect();
  return { start: top, end: bottom };
}

/** From the inside out, the page last. */
function scrollersOf(element: Element): readonly Element[] {
  const { body, documentElement, scrollingElement } = element.ownerDocument;
  const found: Element[] = [];
  for (let el: Element | null = element; el; el = drawnParent(el)) {
    // Their overflow is the page's.
    if (el === body || el === documentElement) break;
    const { overflowY, position } = getComputedStyle(el);
    if (/auto|scroll/.test(overflowY)) found.push(el);
    // It does not move with what is around it.
    if (position === 'fixed' || position === 'sticky') break;
  }
  return scrollingElement ? [...found, scrollingElement] : found;
}
