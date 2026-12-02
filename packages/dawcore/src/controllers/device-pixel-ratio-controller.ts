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
    this.last = getDevicePixelRatio();
    this.unsubscribe = subscribeDevicePixelRatio(() => {
      const previous = this.last;
      this.last = getDevicePixelRatio();
      if (this.last !== previous) this.host.requestUpdate('devicePixelRatio', previous);
    });
  }

  hostDisconnected(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }
}
