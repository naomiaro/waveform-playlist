/**
 * The scroll while something is dragged near the top or bottom edge of what is
 * shown, for `<daw-editor>`. The React editor drags with dnd-kit, whose
 * `AutoScroller` it gives these numbers to; this follows its rule for up and
 * down. For a drag that goes to the place under the pointer, never for one
 * measured by how far the pointer moved (a trim, an annotation's edge, a grip
 * outside the row it moves).
 */
import { drawnParent } from './drawnParent';

/** The part of the height, at each end of what is shown, in which a drag scrolls it. */
export const EDGE_SCROLL_ZONE = 0.2;

/**
 * Pixels a frame with the pointer at the very edge. The step grows from 0 where
 * the zone starts, and goes on growing past the edge.
 */
export const EDGE_SCROLL_STEP = 25;

/** How far beside a scroller, in pixels, the pointer still scrolls it. */
const SIDE_TOLERANCE = 10;

/** A place in the viewport: `clientX` and `clientY`. */
export interface EdgeScrollPointer {
  readonly x: number;
  readonly y: number;
}

/** The scroll of one drag, made by `createEdgeScroll`. */
export interface EdgeScroll {
  /** The pointer has moved to here. */
  move(pointer: EdgeScrollPointer): void;
  /** One frame of the drag: scrolls at most one step, and returns whether it did. */
  step(): boolean;
}

/** A box in the viewport, as `getBoundingClientRect()` gives it. */
export interface EdgeScrollBox {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface EdgeScrollOptions {
  /**
   * Where `element` is on the screen, for one that scrolls and has parts of it
   * beside it (row names, a ruler): the box around them all. Asked
   * at each step. By default the element's own box.
   */
  readonly shownPart?: () => EdgeScrollBox;
}

/**
 * The scroll near an edge for one drag of something in `element`, pressed at
 * `pointer`. Each step scrolls the innermost scroller around `element`, itself
 * included, that the pointer is over (over the ones around it too: they can cut
 * it off), that has it in its zone and that is not at its end, else the page. A
 * scroller the pointer leaves goes on while it is being scrolled. Only the ways
 * the pointer has moved: a press in a zone scrolls nothing by itself.
 */
export function createEdgeScroll(
  element: Element,
  pointer: EdgeScrollPointer,
  options: EdgeScrollOptions = {}
): EdgeScroll {
  let at = pointer;
  // Out of the window the pointer is over nothing: over what it was over last.
  let lastShown = pointer;
  let hasMovedUp = false;
  let hasMovedDown = false;
  let scrolling: Element | null = null;

  /** Where a scroller is on the screen: the page is the window. */
  const shownPart = (scroller: Element): EdgeScrollBox => {
    if (isPage(scroller)) return windowOf(scroller);
    const ofElement = scroller === element ? options.shownPart?.() : undefined;
    return ofElement ?? scroller.getBoundingClientRect();
  };

  const stepOf = (scroller: Element, isOver: boolean): number => {
    const box = shownPart(scroller);
    if (at.x < box.left - SIDE_TOLERANCE || at.x > box.right + SIDE_TOLERANCE) return 0;
    const zone = (box.bottom - box.top) * EDGE_SCROLL_ZONE;
    if (!isOver || !(zone > 0)) return 0;
    const { scrollTop, clientHeight, scrollHeight } = scroller;
    const before = box.top + zone - at.y;
    if (before > 0 && hasMovedUp && scrollTop > 0) return (-EDGE_SCROLL_STEP * before) / zone;
    const after = at.y - (box.bottom - zone);
    // `scrollTop` has fractions and the two heights have none.
    const isAtEnd = scrollTop + clientHeight >= scrollHeight - 1;
    return after > 0 && hasMovedDown && !isAtEnd ? (EDGE_SCROLL_STEP * after) / zone : 0;
  };

  return {
    move(next) {
      hasMovedUp ||= next.y < at.y;
      hasMovedDown ||= next.y > at.y;
      at = next;
      if (contains(windowOf(element), next)) lastShown = next;
    },
    step() {
      const scrollers = scrollersOf(element);
      const isUnderPointer = (scroller: Element) =>
        isPage(scroller) || contains(shownPart(scroller), lastShown);
      for (const [index, scroller] of scrollers.entries()) {
        const isOver = scroller === scrolling || scrollers.slice(index).every(isUnderPointer);
        const by = stepOf(scroller, isOver);
        if (by === 0) continue;
        // `scroll-behavior: smooth` would start anew in every frame. Not in every DOM of a test.
        scroller.scrollTo?.({ top: scroller.scrollTop + by, behavior: 'instant' });
        scrolling = scroller;
        return true;
      }
      scrolling = null;
      return false;
    },
  };
}

function contains(
  { top, bottom, left, right }: EdgeScrollBox,
  { x, y }: EdgeScrollPointer
): boolean {
  return y >= top && y <= bottom && x >= left && x <= right;
}

function isPage(scroller: Element): boolean {
  return scroller === scroller.ownerDocument.scrollingElement;
}

/** The window, or the part of it a pinch zoom shows. */
function windowOf({ ownerDocument }: Element): EdgeScrollBox {
  const { clientWidth, clientHeight } = ownerDocument.scrollingElement ?? ownerDocument.body;
  const shown = ownerDocument.defaultView?.visualViewport;
  const { offsetTop = 0, offsetLeft = 0 } = shown ?? {};
  return {
    top: offsetTop,
    bottom: offsetTop + (shown?.height ?? clientHeight),
    left: offsetLeft,
    right: offsetLeft + (shown?.width ?? clientWidth),
  };
}

/** From the inside out, the page last. */
function scrollersOf(element: Element): readonly Element[] {
  const { scrollingElement } = element.ownerDocument;
  const found: Element[] = [];
  for (let el: Element | null = element; el; el = drawnParent(el)) {
    if (givesOverflowToPage(el)) break;
    const { overflowY, position } = getComputedStyle(el);
    if (/auto|scroll/.test(overflowY)) found.push(el);
    // It does not move with what is around it.
    if (position === 'fixed' || position === 'sticky') break;
  }
  return scrollingElement ? [...found, scrollingElement] : found;
}

/**
 * Whether the overflow set on `element` is the page's: that of the root, and
 * that of the body unless the root has one of its own.
 */
function givesOverflowToPage(element: Element): boolean {
  const { body, documentElement } = element.ownerDocument;
  if (element === documentElement) return true;
  // `visible`, or empty in the DOM of a test.
  const isRootsOwn = /auto|scroll|hidden|clip/.test(getComputedStyle(documentElement).overflowY);
  return element === body && !isRootsOwn;
}
