/**
 * Focus across a redraw that reorders the controls rows (#1116). Lit's keyed
 * `repeat` moves a row by taking its element out of the DOM and putting it
 * back, which takes the focus out of it: a track moved with its own button, or
 * by an Undo, left the keyboard user on `<body>`. React's renderer puts the
 * focus back by itself.
 */

/** `focusVisible` keeps the ring as it was; a browser that does not know it decides itself. */
type RestoreOptions = FocusOptions & { focusVisible?: boolean };

/** The element that has the focus, inside every open shadow root on the way. */
function deepActiveElement(doc: Document): Element | null {
  let active = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** The parent a node is drawn in: its slot, its parent, or its shadow root's host. */
function drawnIn(node: Node): Node | null {
  const slot = node instanceof Element ? node.assignedSlot : null;
  return slot ?? node.parentNode ?? (node instanceof ShadowRoot ? node.host : null);
}

/** Whether `el` is drawn in a controls row of `root`, through slots and shadow roots. */
function isInControlsRow(el: Element, root: ShadowRoot): boolean {
  for (let node: Node | null = el; node; node = drawnIn(node)) {
    if (node instanceof Element && node.matches('.controls-row') && node.getRootNode() === root) {
      return true;
    }
  }
  return false;
}

/**
 * Call it before the redraw. The function it returns, called right after,
 * puts the focus back on the same control, with no scrolling, when the redraw
 * took it. It does nothing when the control is gone, or when the page has put
 * the focus somewhere else. `null` when no control of a row has the focus.
 */
export function holdControlsFocus(root: ShadowRoot): (() => void) | null {
  const doc = root.ownerDocument;
  const held = deepActiveElement(doc);
  if (!(held instanceof HTMLElement) || !isInControlsRow(held, root)) return null;
  const options: RestoreOptions = {
    preventScroll: true,
    focusVisible: held.matches(':focus-visible'),
  };
  return () => {
    const now = deepActiveElement(doc);
    const nowhere = now === null || now === doc.body || now === doc.documentElement;
    if (nowhere && held.isConnected) held.focus(options);
  };
}
