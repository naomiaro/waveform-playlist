/**
 * Who takes a key press before the annotation keys, in both editors. The
 * annotation keys are handled by the lane and the list, on the focused
 * element, before the shortcut lists' listeners on the window or the document
 * see the key; they ask here first. Two things go first (maintainer): a
 * shortcut of the app's own (`additionalShortcuts`, `customShortcuts`), and
 * Stop while playing or recording. React's `<KeyboardShortcuts>` and
 * `usePlaybackShortcuts` and dawcore's `<daw-keyboard-shortcuts>` register a check while they are
 * mounted.
 *
 * A check belongs to one editor, and a widget asks its own editor's checks
 * only (maintainer, #1170): with two editors on a page, one that plays takes
 * no key from the annotations of the other. The editor is named by an object
 * it owns for its whole life: the `<daw-editor>` element (also before it is
 * defined: an upgrade keeps the element), or in React the provider's
 * `usePlaybackRefs().currentTimeRef`. What has no editor (`null`) registers
 * nothing and is told that nothing goes first.
 *
 * The registry is on `globalThis` under a versioned key, so two copies of
 * this package on one page share it. The version is that of what is stored:
 * v1 (core 14) was one set of checks for the page, and a copy that reads v1
 * and one that reads v2 do not see each other's checks.
 */
export type TakesKeyFirst = (event: KeyboardEvent) => boolean;

type Registry = WeakMap<object, Set<TakesKeyFirst>>;

const REGISTRY_KEY = Symbol.for('@waveform-playlist/core/shortcuts-first/v2');

function registry(): Registry {
  const holder = globalThis as unknown as Record<symbol, Registry | undefined>;
  let checks = holder[REGISTRY_KEY];
  if (!checks) {
    checks = new WeakMap();
    holder[REGISTRY_KEY] = checks;
  }
  return checks;
}

/**
 * Adds a check to `editor`'s; the returned function removes it again. With no
 * editor (`null`) nothing is added.
 */
export function registerShortcutsFirst(editor: object | null, takes: TakesKeyFirst): () => void {
  if (editor == null) return () => {};
  const checks = registry();
  const own = checks.get(editor) ?? new Set<TakesKeyFirst>();
  checks.set(editor, own);
  own.add(takes);
  return () => {
    own.delete(takes);
  };
}

/**
 * True when a check of `editor` takes the key press before the annotation
 * keys of its widgets. False with no editor (`null`).
 */
export function takenBeforeAnnotationKeys(editor: object | null, event: KeyboardEvent): boolean {
  if (editor == null) return false;
  for (const takes of registry().get(editor) ?? []) {
    if (takes(event)) return true;
  }
  return false;
}
