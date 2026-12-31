/** The parent as drawn: through a slot, and from a shadow root to its host. */
export function drawnParent(element: Element): Element | null {
  if (element.assignedSlot) return element.assignedSlot;
  const parent = element.parentNode;
  return parent instanceof ShadowRoot ? parent.host : element.parentElement;
}

/**
 * Whether the overflow set on `element` is the page's: that of the root, and
 * that of the body unless the root has one of its own.
 */
export function givesOverflowToPage(element: Element): boolean {
  const { body, documentElement } = element.ownerDocument;
  if (element === documentElement) return true;
  // `visible`, or empty in the DOM of a test.
  const isRootsOwn = /auto|scroll|hidden|clip/.test(getComputedStyle(documentElement).overflowY);
  return element === body && !isRootsOwn;
}
