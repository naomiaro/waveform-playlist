/**
 * Who takes a key press before the annotation keys, in both editors. The
 * annotation keys are handled by the lane and the list, on the focused
 * element, before the shortcut lists' listeners on the window or the document
 * see the key; they ask here first. Two things go first (maintainer): a
 * shortcut of the app's own (`additionalShortcuts`, `customShortcuts`), and
 * Stop while playing. React's `<KeyboardShortcuts>` and `usePlaybackShortcuts`
 * and dawcore's `<daw-keyboard-shortcuts>` register a check while they are
 * mounted.
 *
 * The registry is on `globalThis` under a versioned key, so two copies of
 * this package on one page share it.
 */
export type TakesKeyFirst = (event: KeyboardEvent) => boolean;

const REGISTRY_KEY = Symbol.for('@waveform-playlist/core/shortcuts-first/v1');

function registry(): Set<TakesKeyFirst> {
  const holder = globalThis as unknown as Record<symbol, Set<TakesKeyFirst> | undefined>;
  let set = holder[REGISTRY_KEY];
  if (!set) {
    set = new Set();
    holder[REGISTRY_KEY] = set;
  }
  return set;
}

/** Adds a check; the returned function removes it again. */
export function registerShortcutsFirst(takes: TakesKeyFirst): () => void {
  const set = registry();
  set.add(takes);
  return () => {
    set.delete(takes);
  };
}

/** True when a registered check takes the key press before the annotation keys. */
export function takenBeforeAnnotationKeys(event: KeyboardEvent): boolean {
  for (const takes of registry()) {
    if (takes(event)) return true;
  }
  return false;
}
