/**
 * Focus across a redraw that reorders the controls rows (#1116). Lit's keyed
 * `repeat` moves a row by taking its element out of the DOM and putting it
 * back, which takes the focus out of it: a track moved with its own button, or
 * by an Undo, left the keyboard user on `<body>`. React's renderer puts the
 * focus back by itself. What the page slots into a custom row keeps its focus
 * without this: only the slot moves (run in Chromium, Firefox and WebKit).
 */

/** The element that has the focus, inside every open shadow root on the way. */
function deepActiveElement(doc: Document): Element | null {
  let active = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** Whether `el` is in a controls row of `root`, through the shadow roots on the way. */
function isInControlsRow(el: Element, root: ShadowRoot): boolean {
  for (let at: Element | null = el; at; ) {
    const scope = at.getRootNode();
    if (scope === root) return at.closest('.controls-row') !== null;
    at = scope instanceof ShadowRoot ? scope.host : null;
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
  return () => {
    const now = deepActiveElement(doc);
    const nowhere = now === null || now === doc.body || now === doc.documentElement;
    if (nowhere && held.isConnected) held.focus({ preventScroll: true });
  };
}
