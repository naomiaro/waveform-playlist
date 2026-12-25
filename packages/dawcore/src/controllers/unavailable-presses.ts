import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { stopUnavailablePresses } from '@waveform-playlist/core';

const PRESSES = ['pointerdown', 'keydown', 'click'] as const;

/**
 * The inner `<button>` of an element does nothing while it is unavailable
 * (`aria-disabled`, #726), nor for a press that began then: core's rule, which
 * reads the attribute. So the element is drawn as it is now before each event
 * of a press reaches the button: what decides (the target's playback, a track
 * that is gone) can have changed since the last redraw.
 */
export class UnavailablePresses implements ReactiveController {
  private _button: HTMLButtonElement | null = null;

  constructor(
    private readonly _host: ReactiveControllerHost & HTMLElement,
    drawNow: () => void
  ) {
    _host.addController(this);
    for (const type of PRESSES) _host.addEventListener(type, drawNow, { capture: true });
  }

  /** The button lives as long as its element: its template always has one. */
  hostUpdated(): void {
    if (this._button) return;
    this._button = this._host.shadowRoot?.querySelector('button') ?? null;
    if (this._button) stopUnavailablePresses(this._button);
  }
}
