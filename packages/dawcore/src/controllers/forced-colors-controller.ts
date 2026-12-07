import type { ReactiveController, ReactiveControllerHost } from 'lit';

const FORCED_COLORS_QUERY = '(forced-colors: active)';

function mediaQuery(): MediaQueryList | null {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(FORCED_COLORS_QUERY)
    : null;
}

/**
 * Re-renders its host when forced colours (a high-contrast theme) turn on or
 * off. The browser forces the colours of elements, not what a canvas draws: a
 * host that draws on a canvas reads `active` and draws in a system colour
 * (`CanvasText`) while it is true.
 */
export class ForcedColorsController implements ReactiveController {
  private host: ReactiveControllerHost;
  private query: MediaQueryList | null = null;
  /** The state the host last rendered for. */
  private last = this.active;
  private readonly onChange = () => this.follow();

  constructor(host: ReactiveControllerHost) {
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
    this.last = this.active;
    this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.query?.removeEventListener('change', this.onChange);
    this.query = null;
  }
}
