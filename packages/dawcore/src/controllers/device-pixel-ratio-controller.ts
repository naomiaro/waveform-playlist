import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { getDevicePixelRatio, subscribeDevicePixelRatio } from '../utils/device-pixel-ratio';

/** A Lit element: its `requestUpdate` takes the changed name and old value. */
type Host = ReactiveControllerHost & {
  requestUpdate(name?: PropertyKey, oldValue?: unknown): void;
};

/**
 * Re-renders its host when the device pixel ratio changes (#998). The change
 * reaches `willUpdate` / `updated` as the changed property `devicePixelRatio`
 * (not a declared property: the ratio is the page's, not an option of the
 * element), so a host can redraw what a resize cleared.
 */
export class DevicePixelRatioController implements ReactiveController {
  private host: Host;
  private unsubscribe: (() => void) | null = null;
  /** The ratio the host last rendered for. */
  private last = getDevicePixelRatio();

  constructor(host: Host) {
    this.host = host;
    host.addController(this);
  }

  /** The ratio to draw at now. */
  get value(): number {
    return getDevicePixelRatio();
  }

  hostConnected(): void {
    // A change while the element was out of the page reached no listener.
    if (getDevicePixelRatio() !== this.last) this.follow();
    this.unsubscribe = subscribeDevicePixelRatio(() => this.follow());
  }

  private follow(): void {
    const previous = this.last;
    this.last = getDevicePixelRatio();
    this.host.requestUpdate('devicePixelRatio', previous);
  }

  hostDisconnected(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}
