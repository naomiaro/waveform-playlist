import type { KeyboardEvent } from 'react';

/**
 * `onKeyDown` of a container whose buttons hand the focus on when pressed: a
 * held Enter presses the button that has the focus again and again, so holding
 * it on Remove would remove every effect. Only the first keydown presses.
 */
export function ignoreHeldEnterOnButtons(event: KeyboardEvent) {
  if (event.repeat && event.key === 'Enter' && event.target instanceof HTMLButtonElement) {
    event.preventDefault();
  }
}
