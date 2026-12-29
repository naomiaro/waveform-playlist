export interface ScrollInNearestContainerOptions {
  /** Where the element is put in its container, as in `scrollIntoView()`. */
  block: ScrollLogicalPosition;
  behavior?: ScrollBehavior;
}

/**
 * Scrolls an element into view in the nearest container that scrolls, and
 * nothing around it: a list that follows playback must not move the page under
 * the reader. `scrollIntoView({ container: 'nearest' })` says the same, but a
 * browser without that option (Firefox 159) leaves it out without a word and
 * scrolls the page too. Up and down only. An element in no such container has
 * the page as its container, which is scrolled then.
 */
export function scrollInNearestContainer(
  element: Element,
  { block, behavior }: ScrollInNearestContainerOptions
): void {
  const container = nearestContainer(element);
  if (!container) {
    // Not in every DOM of a test (jsdom, happy-dom); the same for `scrollTo`.
    element.scrollIntoView?.({ block, behavior });
    return;
  }
  const box = element.getBoundingClientRect();
  const start = box.top - container.getBoundingClientRect().top - container.clientTop;
  const by = distance(block, start, box.height, container.clientHeight);
  if (by !== 0) container.scrollTo?.({ top: container.scrollTop + by, behavior });
}

/** How far to scroll for an element `start` pixels below the top of what is shown. */
function distance(
  block: ScrollLogicalPosition,
  start: number,
  height: number,
  shown: number
): number {
  const toEnd = start + height - shown;
  if (block === 'start') return start;
  if (block === 'end') return toEnd;
  if (block === 'center') return (start + toEnd) / 2;
  // Whole in view, or over both ends: it stays. Else the edge that is less far.
  if (start >= 0 === toEnd <= 0) return 0;
  return Math.abs(start) < Math.abs(toEnd) ? start : toEnd;
}

function nearestContainer(element: Element): Element | null {
  const { body, documentElement } = element.ownerDocument;
  for (let el = parentOf(element); el; el = parentOf(el)) {
    // Their overflow is the page's.
    if (el === body || el === documentElement) return null;
    if (/auto|scroll|hidden/.test(getComputedStyle(el).overflowY)) return el;
  }
  return null;
}

/** The parent as drawn: through a slot, and from a shadow root to its host. */
function parentOf(element: Element): Element | null {
  if (element.assignedSlot) return element.assignedSlot;
  const parent = element.parentNode;
  return parent instanceof ShadowRoot ? parent.host : element.parentElement;
}
