import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { observeRootFontSize, rootFontSizePx } from '@waveform-playlist/core';

/**
 * Re-renders its host when the page's root font size changes (core's
 * `observeRootFontSize`), so labels spaced by it (`labelCharWidth()`) are
 * spaced again for the new size without waiting for a scroll, a zoom or a
 * resize.
 */
export class RootFontSizeController implements ReactiveController {
  private host: ReactiveControllerHost;
  private unsubscribe: (() => void) | null = null;
  /** The size the host last rendered for. */
  private last = rootFontSizePx();

  constructor(host: ReactiveControllerHost) {
    this.host = host;
    host.addController(this);
  }

  hostConnected(): void {
    // A change while the element was out of the page reached no callback.
    this.follow(rootFontSizePx());
    this.unsubscribe = observeRootFontSize((px) => this.follow(px));
  }

  private follow(px: number): void {
    if (px === this.last) return;
    this.last = px;
    this.host.requestUpdate();
  }

  hostDisconnected(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}
