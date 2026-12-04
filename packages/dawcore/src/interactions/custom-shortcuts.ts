import { matchesKeyBinding } from '@waveform-playlist/core';
import type { KeyboardShortcut } from '@waveform-playlist/core';

/**
 * The connected `<daw-keyboard-shortcuts>` elements, for one question: does a
 * shortcut of the page's own (`customShortcuts`) run on this key press? The
 * page's shortcuts come before every built-in key, and the annotation keys
 * are handled by `<daw-annotation-track>`, in a listener that runs earlier
 * than `<daw-keyboard-shortcuts>`' and stops the event: it asks here first.
 *
 * The elements own their shortcuts; this holds only who is connected.
 */
interface CustomShortcutSource {
  readonly customShortcuts: readonly KeyboardShortcut[];
}

const connected = new Set<CustomShortcutSource>();

/** Called by `<daw-keyboard-shortcuts>` when it connects; the result removes it again. */
export function registerCustomShortcutSource(source: CustomShortcutSource): () => void {
  connected.add(source);
  return () => {
    connected.delete(source);
  };
}

/** True when a connected element has a custom shortcut on the event's key combination. */
export function customShortcutTakes(event: KeyboardEvent): boolean {
  for (const source of connected) {
    if (source.customShortcuts.some((shortcut) => matchesKeyBinding(event, shortcut))) return true;
  }
  return false;
}
