import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { getRootFontPx, subscribeRootFontSize } from '../utils/root-font-size';

/**
 * Re-renders its host when the page's root font size changes, so labels
 * spaced by it (`labelCharWidth()`) are spaced again for the new size without
 * waiting for a scroll, a zoom or a resize.
 */
export class RootFontSizeController implements ReactiveController {
  private host: ReactiveControllerHost;
  private unsubscribe: (() => void) | null = null;
  /** The size the host last rendered for. */
  private last = getRootFontPx();

  constructor(host: ReactiveControllerHost) {
    this.host = host;
    host.addController(this);
  }

  hostConnected(): void {
    // A change while the element was out of the page reached no listener.
    this.followIfChanged();
    this.unsubscribe = subscribeRootFontSize(() => this.followIfChanged());
  }

  private followIfChanged(): void {
    const now = getRootFontPx();
    if (now === this.last) return;
    this.last = now;
    this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}
