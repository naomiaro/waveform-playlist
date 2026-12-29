import { isPositiveFinite } from './positiveFinite';

export interface ScrollInNearestContainerOptions {
  /** Where the element is put in its container, as in `scrollIntoView()`. */
  block: ScrollLogicalPosition;
  behavior?: ScrollBehavior;
  /**
   * Keeps an element that has or holds the focus in the window: what is around
   * the container is scrolled too then, as little as that takes, and all of it at
   * once, whatever `behavior`. For a scroll the user asked for with a key or a
   * press, never for one that follows playback: the focus can be in a row the
   * user has long scrolled away from.
   */
  keepFocusInView?: boolean;
}

/**
 * Scrolls an element into view in the nearest container that scrolls, and
 * nothing around it: a list that follows playback must not move the page under
 * the reader. `scrollIntoView({ container: 'nearest' })` says the same, but a
 * browser without that option (Firefox 159) leaves it out without a word and
 * scrolls the page too. Unlike it: up and down only, and `scroll-padding` and
 * `scroll-margin` count only in the scroll that `keepFocusInView` adds. An element in no such container has the page
 * as its container, which is scrolled then.
 *
 * Why `keepFocusInView`: the browser's own scroll to a focused element is not
 * enough. This one can move it out again, and WebKit, which makes its own later,
 * drops it when something else scrolls.
 */
export function scrollInNearestContainer(
  element: Element,
  { block, behavior, keepFocusInView = false }: ScrollInNearestContainerOptions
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
  // `offsetHeight` is rounded: less than a pixel apart is no scale.
  const { offsetHeight } = container as HTMLElement;
  const drawn = around.height / offsetHeight;
  const isScaled = isPositiveFinite(drawn) && Math.abs(around.height - offsetHeight) >= 1;
  const scale = isScaled ? drawn : 1;
  const start = (box.top - around.top) / scale - container.clientTop;
  const by = distance(block, start, box.height / scale, container.clientHeight);
  const follows = keepFocusInView && holdsFocus(element);
  // At once: a scroll still on its way would be replaced by the second one.
  const how = follows ? 'instant' : behavior;
  if (by !== 0) container.scrollTo?.({ top: container.scrollTop + by, behavior: how });
  if (follows) element.scrollIntoView?.({ block: 'nearest', behavior: how });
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
