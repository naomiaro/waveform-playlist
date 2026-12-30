import { stopUnavailablePresses } from '@waveform-playlist/core';

/**
 * A callback ref for a button that can be unavailable (`aria-disabled="true"`):
 * core's `stopUnavailablePresses`, the rule of both editors (#726). A click on
 * it (from the pointer, Space or Enter) stops at the button while it is
 * unavailable, and so does the click of a press that began then.
 *
 * Its listeners are native and on the button itself: React handles clicks at
 * its root, so a `stopPropagation()` in an `onClick` cannot keep the click from
 * a native listener on an element between the button and the root.
 *
 * Pass the function itself as the `ref` (`ref={stopUnavailableClicks}`): its
 * identity never changes, so React attaches it once and removes it on unmount.
 */
export function stopUnavailableClicks(button: HTMLElement | null): (() => void) | undefined {
  return button ? stopUnavailablePresses(button) : undefined;
}
