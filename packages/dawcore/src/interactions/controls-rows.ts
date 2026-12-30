/** True when a `<daw-track>` has `slot="controls"` content assigned to its slot. */
export function hasControlsContent(trackEl: Element): boolean {
  return (trackEl.shadowRoot?.querySelector('slot')?.assignedElements().length ?? 0) > 0;
}

/**
 * Assigns `nodes` to `slot`, unless it has exactly them: in WebKit an
 * `assign()`, also one that changes nothing, ends a drag of any range input in
 * the same shadow tree, and scrolls a strip to a focused slider its row cuts.
 */
function assignNodes(slot: HTMLSlotElement, nodes: readonly (Element | Text)[]): void {
  const current = slot.assignedNodes();
  if (current.length === nodes.length && nodes.every((node, i) => node === current[i])) return;
  slot.assign(...nodes);
}

/**
 * The editor's manual slot assignment (#484), checked after every render:
 * each custom row's slot gets its `<daw-track>`; the `hidden` ones (a
 * `<daw-track>` with controls content and no custom row) are assigned to the
 * editor's hidden slot: not drawn; the trailing slot gets every other Element
 * and Text child of the editor. Comments and processing instructions are
 * skipped (the browsers throw for them). Derived from the DOM each time;
 * nothing is stored.
 */
export function assignEditorSlots(
  editor: HTMLElement,
  trailing: HTMLSlotElement,
  hiddenSlot: HTMLSlotElement,
  rows: ReadonlyArray<readonly [HTMLSlotElement, Element]>,
  hidden: ReadonlySet<Node>
): void {
  const inRows = new Set<Node>();
  for (const [slot, trackEl] of rows) {
    assignNodes(slot, [trackEl]);
    inRows.add(trackEl);
  }
  const children = [...editor.childNodes].filter(
    (node): node is Element | Text =>
      (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) && !inRows.has(node)
  );
  assignNodes(
    hiddenSlot,
    children.filter((node) => hidden.has(node))
  );
  assignNodes(
    trailing,
    children.filter((node) => !hidden.has(node))
  );
}
