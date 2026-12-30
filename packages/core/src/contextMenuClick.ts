/**
 * Whether a `click` is the one that opens the context menu: Ctrl and the main
 * button on a Mac. Chrome sends no `click` for it, Safari and Firefox do, so a
 * control that plays on a click asks this first. Elsewhere Ctrl+click is a
 * click like any other. One rule for both editors.
 */
export function isContextMenuClick(event: { readonly ctrlKey: boolean }): boolean {
  return event.ctrlKey && typeof navigator !== 'undefined' && /^Mac/.test(navigator.platform);
}
