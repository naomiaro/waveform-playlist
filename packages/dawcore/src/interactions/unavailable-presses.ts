import type { ReactiveElement } from 'lit';
import { stopUnavailablePresses } from '@waveform-playlist/core';

const PRESSES = ['pointerdown', 'keydown', 'click'] as const;

/**
 * An element's inner `<button>` does nothing while it is unavailable
 * (`aria-disabled`, #726), nor for a press that began then: core's rule, which
 * reads the attribute. So `drawNow` draws the element as it is now before each
 * event of a press: what decides (the target's playback, a track that is gone)
 * can have changed since the last redraw.
 *
 * Called in the element's constructor: both run before every listener a page
 * adds to the element afterwards, one of the capture phase included.
 */
export function ignoreUnavailablePresses(
  element: ReactiveElement,
  drawNow: (press: Event) => void
): void {
  for (const type of PRESSES) element.addEventListener(type, drawNow, { capture: true });
  stopUnavailablePresses(element);
}
