/**
 * The connected `<daw-keyboard-shortcuts>` elements, for one question: does
 * one of them take this key press before the annotation keys? Two things do:
 * a shortcut of the page's own (`customShortcuts`, which come before every
 * built-in key), and Stop while the editor is playing. The annotation keys
 * are handled by `<daw-annotation-track>`, in a listener that runs earlier
 * than `<daw-keyboard-shortcuts>`' and stops the event: it asks here first.
 *
 * The elements own their shortcuts; this holds only who is connected.
 */
type TakesFirst = (event: KeyboardEvent) => boolean;

const connected = new Set<TakesFirst>();

/** Called by `<daw-keyboard-shortcuts>` when it connects; the result removes it again. */
export function registerShortcutsFirst(takes: TakesFirst): () => void {
  connected.add(takes);
  return () => {
    connected.delete(takes);
  };
}

/** True when a connected `<daw-keyboard-shortcuts>` takes the key press before the annotation keys. */
export function takenBeforeAnnotationKeys(event: KeyboardEvent): boolean {
  for (const takes of connected) {
    if (takes(event)) return true;
  }
  return false;
}
