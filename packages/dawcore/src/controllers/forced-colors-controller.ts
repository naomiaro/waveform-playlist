import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';

/** A Lit element: its `requestUpdate` takes the changed name and old value. */
type Host = ReactiveControllerHost & {
  requestUpdate(name?: PropertyKey, oldValue?: unknown): void;
};

function mediaQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(FORCED_COLORS_QUERY)
    : null;
}

/**
 * Re-renders its host when forced colours (a high-contrast theme) turn on or
 * off. The browser forces the colours of elements, not what a canvas draws: a
 * host that draws on a canvas reads `active` and draws in a system colour
 * (core's `FORCED_SYSTEM_COLORS`) while it is true. The change reaches
 * `willUpdate` / `updated` as the changed property `forcedColors` (not a
 * declared property: forced colours are the page's, not an option of the
 * element), so a host that redraws only what changed can redraw everything.
 */
export class ForcedColorsController implements ReactiveController {
  private host: Host;
  private query: MediaQueryList | null = null;
  /** The state the host last rendered for. */
  private last = this.active;
  private readonly onChange = () => this.follow();

  constructor(host: Host) {
    this.host = host;
    host.addController(this);
  }

  /** Whether the page is shown in forced colours now. */
  get active(): boolean {
    return mediaQuery()?.matches ?? false;
  }

  hostConnected(): void {
    // A change while the element was out of the page reached no listener.
    if (this.active !== this.last) this.follow();
    this.query = mediaQuery();
    this.query?.addEventListener('change', this.onChange);
  }

  private follow(): void {
    const previous = this.last;
    this.last = this.active;
    this.host.requestUpdate('forcedColors', previous);
  }

  hostDisconnected(): void {
    this.query?.removeEventListener('change', this.onChange);
    this.query = null;
  }
}
