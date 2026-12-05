/**
 * A callback ref for a button that can be unavailable (`aria-disabled="true"`):
 * while it is, a click on the button (from the pointer, Space or Enter) stops
 * at the button, as a disabled button's click never reaches anything (#726).
 * The button keeps focus, which `disabled` would take away.
 *
 * The listener is native and on the button itself: React handles clicks at its
 * root, so a `stopPropagation()` in an `onClick` cannot keep the click from a
 * native listener on an element between the button and the root. It also stops
 * the button's own later listeners, and the button's `onClick`. A listener an
 * ancestor added for the capture phase still sees the click, which it would
 * not for a disabled button: the click reaches the ancestors on its way down,
 * before it reaches the button.
 *
 * Pass the function itself as the `ref` (`ref={stopUnavailableClicks}`): its
 * identity never changes, so React attaches it once and removes it on unmount.
 */
export function stopUnavailableClicks(button: HTMLElement | null): (() => void) | undefined {
  if (!button) return undefined;
  const stop = (event: Event) => {
    if (button.getAttribute('aria-disabled') === 'true') event.stopImmediatePropagation();
  };
  button.addEventListener('click', stop);
  return () => button.removeEventListener('click', stop);
}
