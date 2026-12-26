import type { KeyboardEvent, KeyboardEventHandler } from 'react';
import { ignoreHeldEnter } from '@waveform-playlist/core';

type Handler = KeyboardEventHandler<HTMLButtonElement>;

/** The caller's own handler, then the rule. */
const withRule = (own?: Handler) => (event: KeyboardEvent<HTMLButtonElement>) => {
  own?.(event);
  // Read from the element: `aria-pressed` may come from a later `attrs`.
  if (event.currentTarget.hasAttribute('aria-pressed')) ignoreHeldEnter(event);
};

/**
 * For the `attrs` of a styled button: with `aria-pressed` it is a toggle, and
 * flips once however long Enter is held.
 *
 * Destructured, since styled-components writes the attrs onto the props object
 * it passes in. It leaves an attr out when the caller gives that prop as
 * `undefined`, so without an own `onKeyDown` the rule runs in the capture phase.
 */
export const toggleKeyDown = ({
  onKeyDown,
  onKeyDownCapture,
}: {
  onKeyDown?: Handler;
  onKeyDownCapture?: Handler;
}) =>
  onKeyDown ? { onKeyDown: withRule(onKeyDown) } : { onKeyDownCapture: withRule(onKeyDownCapture) };
