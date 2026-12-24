/** The element that has the focus, inside every open shadow root on the way. */
export function deepActiveElement(doc: Document): Element | null {
  let active = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** The parent of `el`, or the host of the shadow root it is at the top of. */
export function composedParent(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const scope = el.getRootNode();
  return 'host' in scope ? (scope as ShadowRoot).host : null;
}

/** No element has the focus: it is on `<body>`, or nowhere. */
export function focusIsNowhere(doc: Document): boolean {
  const now = deepActiveElement(doc);
  return now === null || now === doc.body || now === doc.documentElement;
}

/**
 * Keeps the focus through a move of its element in the DOM (#1116, #1256). An
 * element taken out of the document and put back, itself or with what holds
 * it, loses the focus to `<body>` in every browser: a clip or a track dropped
 * by dnd-kit, a row of controls reordered by Lit.
 *
 * Call it before the move. The function it returns, called after it, puts the
 * focus back on the same element, with no scrolling. It does nothing when the
 * element is gone, or when the focus is somewhere else by then. `null` when
 * neither the focused element nor anything that holds it, through shadow
 * roots, is one that `isMoved` names.
 */
export function holdFocus(
  doc: Document,
  isMoved: (element: Element) => boolean
): (() => void) | null {
  const held = deepActiveElement(doc) as HTMLElement | null;
  let at: Element | null = held;
  while (at && !isMoved(at)) at = composedParent(at);
  if (!held || !at) return null;
  return () => {
    if (focusIsNowhere(doc) && held.isConnected) held.focus({ preventScroll: true });
  };
}
