/**
 * The element that has the focus, inside every open shadow root on the way,
 * as seen from `from`: a document, or a node in a shadow tree. A closed root
 * around that node hides the focus in it from the document, not from the node.
 */
export function deepActiveElement(from: Node): Element | null {
  let root = from.getRootNode() as Document | ShadowRoot;
  while (!root.activeElement && 'host' in root) {
    root = root.host.getRootNode() as Document | ShadowRoot;
  }
  let active = root.activeElement ?? from.ownerDocument?.activeElement ?? null;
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
export function focusIsNowhere(from: Node): boolean {
  const now = deepActiveElement(from);
  if (now === null) return true;
  return now === now.ownerDocument.body || now === now.ownerDocument.documentElement;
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
