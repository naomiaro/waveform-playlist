/** True when a `<daw-track>` has `slot="controls"` content assigned to its slot. */
export function hasControlsContent(trackEl: Element): boolean {
  return (trackEl.shadowRoot?.querySelector('slot')?.assignedElements().length ?? 0) > 0;
}
