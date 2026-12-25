import { followPress, isUnavailable } from './heldPress';

/**
 * Framework-agnostic keyboard shortcut handling.
 * Used by both React (useKeyboardShortcuts) and Web Components (daw-editor).
 */

export interface KeyboardShortcut {
  key: string;
  /** Ctrl must be held; unset or `false`: must not be. */
  ctrlKey?: boolean;
  /** `true`: Shift must be held; `false`: must not be; unset: either. */
  shiftKey?: boolean;
  /** Meta (Cmd) must be held; unset or `false`: must not be. */
  metaKey?: boolean;
  /** Alt must be held; unset or `false`: must not be. */
  altKey?: boolean;
  action: () => void;
  description?: string;
  preventDefault?: boolean;
}

/** A key + modifier combination, without an action. Used for remapping maps. */
export type KeyBinding = Pick<
  KeyboardShortcut,
  'key' | 'ctrlKey' | 'shiftKey' | 'metaKey' | 'altKey'
>;

/**
 * True when a keyboard event belongs to an active input-method (IME)
 * composition: `isComposing` is set, the key is `'Process'`, or the legacy
 * `keyCode` is `229`. Browsers report 229 on the `keydown` of every key of a
 * composition. Safari also does for the Enter or Escape that ends it, which
 * arrives after `compositionend` with `isComposing` false.
 *
 * Ask it before acting on Enter or Escape in a text field: there Enter
 * confirms the text being composed and Escape cancels it. In a React handler
 * pass `event.nativeEvent`.
 */
export function isComposingKey(
  event: Pick<KeyboardEvent, 'isComposing' | 'key' | 'keyCode'>
): boolean {
  return event.isComposing === true || event.key === 'Process' || event.keyCode === 229;
}

/**
 * Does a keyboard event match a key binding?
 *
 * Ctrl, Meta (Cmd) and Alt match exactly: `true` must be pressed, and unset or
 * `false` must NOT be, so `{ key: 's' }` is the S key alone and leaves Cmd+S
 * to the browser. Shift is the exception: unset matches either state, because
 * Shift changes the key itself (`{`, `?`, `S`); `true` and `false` are exact.
 * `null` reads as unset.
 */
export function matchesKeyBinding(event: KeyboardEvent, binding: KeyBinding): boolean {
  const keyMatch =
    event.key.toLowerCase() === binding.key.toLowerCase() || event.key === binding.key;
  // `=== true` on both sides: an event built by hand without the modifier
  // fields reads as "not held".
  const ctrlMatch = (event.ctrlKey === true) === (binding.ctrlKey === true);
  const metaMatch = (event.metaKey === true) === (binding.metaKey === true);
  const altMatch = (event.altKey === true) === (binding.altKey === true);
  const shiftMatch =
    binding.shiftKey == null || (event.shiftKey === true) === (binding.shiftKey === true);
  return keyMatch && ctrlMatch && shiftMatch && metaMatch && altMatch;
}

const ELEMENT_NODE = 1;

/**
 * The elements the event passed through, innermost first. `event.target` is
 * retargeted to the shadow host for a listener outside a shadow root, so the
 * composed path is the only way to see a control inside a web component.
 */
function elementPath(event: KeyboardEvent): Element[] {
  const composed = typeof event.composedPath === 'function' ? event.composedPath() : [];
  if (composed.length > 0) {
    return composed.filter(
      (node): node is Element => (node as Node | null)?.nodeType === ELEMENT_NODE
    );
  }
  // Not dispatched (or no composedPath): walk up from the target.
  const path: Element[] = [];
  let current = event.target as Element | null;
  while (current && current.nodeType === ELEMENT_NODE) {
    path.push(current);
    current = current.parentElement;
  }
  return path;
}

/** `element.matches(selector)`, or `fallback` where the selector is not supported. */
function matchesOr(element: Element, selector: string, fallback: boolean): boolean {
  try {
    return element.matches(selector);
  } catch {
    return fallback;
  }
}

/**
 * Controls that take text or use many keys themselves (every `<input>` type,
 * including sliders and checkboxes): no shortcut fires on them.
 */
function ownsAllKeys(element: Element): boolean {
  const tag = element.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    (element as HTMLElement).isContentEditable === true
  );
}

/**
 * Does `key` activate this native control? Buttons and `<summary>` take Space
 * and Enter; a link takes Enter only (Space on a link scrolls the page, so
 * yielding it would lose the shortcut for nothing). A disabled button takes
 * neither, and nor does a button marked `aria-disabled="true"`: it keeps
 * focus while it is unavailable and ignores a press, so the key goes to the
 * shortcuts (#726: after Stop, Space plays).
 *
 * ARIA-role widgets (`role="button"` on a div) are left out on purpose: whether
 * they respond to a key is up to their own script, and yielding to one that
 * does not (a drag handle that is only draggable with a pointer) would just
 * make the key dead.
 */
function activates(element: Element, key: string): boolean {
  if (key !== ' ' && key !== 'Enter') return false;
  const tag = element.tagName;
  if (tag === 'BUTTON') {
    return (element as HTMLButtonElement).disabled !== true && !isUnavailable(element);
  }
  if (tag === 'SUMMARY') return true;
  return key === 'Enter' && (tag === 'A' || tag === 'AREA') && element.hasAttribute('href');
}

/**
 * Is this container actually showing? A closed custom dialog is often left in
 * the page: `hidden`, `aria-hidden`, `display: none`, or (animated ones)
 * `visibility: hidden` / `opacity: 0`. Unknown (no `checkVisibility`, as in
 * test DOMs) counts as showing.
 */
function isRendered(element: Element): boolean {
  if (element.hasAttribute('hidden')) return false;
  if (element.getAttribute('aria-hidden') === 'true') return false;
  const check = (
    element as Element & {
      checkVisibility?: (options?: {
        visibilityProperty?: boolean;
        opacityProperty?: boolean;
      }) => boolean;
    }
  ).checkVisibility;
  if (typeof check !== 'function') return true;
  try {
    return check.call(element, { visibilityProperty: true, opacityProperty: true });
  } catch {
    return true;
  }
}

/** An open modal `<dialog>` or a visible `aria-modal` container: Escape closes it. */
function isOpenModal(element: Element): boolean {
  if (element.getAttribute('aria-modal') === 'true') {
    // A closed custom dialog is often left in the page, hidden, with the
    // attribute still on it. That must not swallow Escape for good.
    return isRendered(element);
  }
  return (
    element.tagName === 'DIALOG' &&
    element.hasAttribute('open') &&
    matchesOr(element, ':modal', true)
  );
}

/**
 * A modal dialog is open in `doc`. Focus is not always inside it: clicking the
 * dialog's own padding can leave focus on `<body>`, and Escape still closes
 * the dialog from there. A modal inside a shadow root is only seen while focus
 * is inside it (the composed path), since this query does not pierce shadow DOM.
 */
function documentHasOpenModal(doc: Document | null | undefined): boolean {
  if (!doc) return false;
  try {
    return Array.from(doc.querySelectorAll('dialog[open], [aria-modal="true"]')).some(isOpenModal);
  } catch {
    return false;
  }
}

/**
 * True when the key already means something to the control that has focus, so
 * a global shortcut must leave it alone:
 *
 * - `<input>` (every type), `<textarea>`, `<select>` and contenteditable keep
 *   every key;
 * - Escape belongs to an open modal dialog, wherever focus is;
 * - Space and Enter belong to a focused `<button>` or `<summary>`, and Enter to
 *   a focused link.
 *
 * It makes no difference how the control got focus. A button the user clicked
 * still has focus, so Space activates it again, exactly as it does on any
 * other page; a shortcut only gets the key once focus is somewhere else.
 *
 * `handleKeyboardEvent` applies this itself. It is exported for listeners that
 * match keys on their own.
 */
export function keyBelongsToFocusedControl(event: KeyboardEvent): boolean {
  const path = elementPath(event);
  const focused = path[0];

  if (event.key === 'Escape') {
    // Also when the event has no element target (dispatched on the document).
    const doc = focused?.ownerDocument ?? (typeof document !== 'undefined' ? document : null);
    if (path.some(isOpenModal) || documentHasOpenModal(doc)) return true;
  }
  if (!focused) return false;
  if (ownsAllKeys(focused)) return true;
  return activates(focused, event.key);
}

/**
 * Events whose default a shortcut prevented (here, in `handleKeyboardEvent`).
 * An Escape prevented by anything else (dnd-kit's pointer sensor and
 * `<daw-editor>` prevent it when they cancel a drag) is not a shortcut; one a
 * shortcut list prevented still reaches the next list (#848, review of #915).
 */
const preventedByShortcut = new WeakSet<Event>();

/**
 * Handle a keyboard event against a list of shortcuts.
 * Pure function, no framework dependency.
 *
 * The first shortcut in the list that matches runs, and only that one: a list
 * that puts the app's shortcuts before the built-in ones lets the app replace
 * a built-in key.
 *
 * Shortcuts do not fire for a key the focused control uses itself; see
 * `keyBelongsToFocusedControl`. Nor for an Escape whose default something
 * other than a shortcut already prevented (a drag cancelled it): an Escape that
 * cancelled a drag does nothing else. Nor for a key of an input method's
 * composition (`isComposingKey`).
 *
 * A key held down is one press, of a shortcut or of the control it began on:
 * while it repeats it presses no control that was unavailable
 * (`aria-disabled="true"`) or did not have the focus at its start, also when
 * `enabled` is `false` by then.
 */
export function handleKeyboardEvent(
  event: KeyboardEvent,
  shortcuts: KeyboardShortcut[],
  enabled: boolean
): void {
  if (!isComposingKey(event) && followPress(event, elementPath(event)[0])) {
    event.preventDefault();
  }

  if (!enabled) return;

  // Ignore key repeat events — holding a key fires keydown repeatedly.
  // Without this guard, holding Space rapidly toggles play/pause.
  if (event.repeat) return;

  // Ignore keys that belong to an active IME composition.
  if (isComposingKey(event)) return;

  // A drag that took the key (dnd-kit's pointer sensor, <daw-editor>'s drag
  // cancel) has already prevented its default: an Escape that cancelled a
  // drag does nothing else (#848). Another shortcut list's own prevention
  // does not count: two lists that both bind Escape both run.
  if (event.key === 'Escape' && event.defaultPrevented && !preventedByShortcut.has(event)) return;

  if (keyBelongsToFocusedControl(event)) return;

  const matchingShortcut = shortcuts.find((shortcut) => matchesKeyBinding(event, shortcut));

  if (matchingShortcut) {
    if (matchingShortcut.preventDefault !== false) {
      event.preventDefault();
      preventedByShortcut.add(event);
    }
    matchingShortcut.action();
  }
}
