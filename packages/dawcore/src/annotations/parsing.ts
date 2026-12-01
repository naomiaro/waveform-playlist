/**
 * True when `child` may still be being filled by the HTML parser: the document is
 * loading, `child` is the last node of `parent` (whitespace after it already ends the
 * wait), and neither `parent` nor any ancestor has a following sibling.
 */
export function mayStillBeParsing(parent: Element, child: Element): boolean {
  if (parent.ownerDocument.readyState !== 'loading') return false;
  if (parent.lastChild !== child) return false;
  for (
    let node: Node | null = parent;
    node && node !== parent.ownerDocument;
    node = node.parentNode
  ) {
    if (node.nextSibling) return false;
  }
  return true;
}
