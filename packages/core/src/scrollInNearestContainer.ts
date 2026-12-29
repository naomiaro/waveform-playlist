import { isPositiveFinite } from './positiveFinite';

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
 * scrolls the page too. Unlike it: up and down only, and `scroll-padding` and
 * `scroll-margin` do not count. An element in no such container has the page
 * as its container, which is scrolled then.
 *
 * An element that has or holds the focus stays on the screen: what is around the
 * container is scrolled too then, as little as that takes. The browser's own
 * scroll to a focused element is not enough: this one can move it out again,
 * and WebKit, which makes its own later, drops it when something else scrolls.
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
  const around = container.getBoundingClientRect();
  // A transform or `zoom` changes the boxes and not the lengths of the container.
  const drawn = around.height / (container as HTMLElement).offsetHeight;
  const scale = isPositiveFinite(drawn) ? drawn : 1;
  const start = (box.top - around.top) / scale - container.clientTop;
  const by = distance(block, start, box.height / scale, container.clientHeight);
  if (by !== 0) container.scrollTo?.({ top: container.scrollTop + by, behavior });
  if (holdsFocus(element)) element.scrollIntoView?.({ block: 'nearest' });
}

/** `:focus-within`, which happy-dom does not have. */
function holdsFocus(element: Element): boolean {
  let active = element.ownerDocument.activeElement;
  while (active && !element.contains(active)) active = active.shadowRoot?.activeElement ?? null;
  return active !== null;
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
