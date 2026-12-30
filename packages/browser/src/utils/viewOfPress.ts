/**
 * The window a press is in, which is another one for a view in a pop-out or an
 * iframe. An element from there is no instance of this window's `Node`.
 */
export function viewOfPress(press: PointerEvent): (Window & typeof globalThis) | null {
  return (press.target as Partial<Node> | null)?.ownerDocument?.defaultView ?? null;
}
