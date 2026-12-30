import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { timelineTabIndex } from '@waveform-playlist/core';

type Host = ReactiveControllerHost & HTMLElement;

/**
 * Keeps the `tabindex` of the editor's `.scroll-area` by core's rule
 * (#1122): 0 while its content overflows it, else -1. The template does not
 * bind the attribute (it writes `-1` once, when the area is created), so a
 * render never undoes what this writes. A `ResizeObserver` on the area (a
 * narrower window) and on its content (a zoom, tracks added) measures it;
 * its first call comes after the first layout, before that frame is painted.
 */
export class TimelineFocusController implements ReactiveController {
  private host: Host;
  private observer: ResizeObserver | null = null;
  private area: HTMLElement | null = null;

  constructor(host: Host) {
    this.host = host;
    host.addController(this);
  }

  hostUpdated(): void {
    // The area is made once, with the shadow root, and kept for the
    // element's life: it is looked up after a (re)connection only.
    if (this.observer) return;
    const area = this.host.shadowRoot?.querySelector<HTMLElement>('.scroll-area') ?? null;
    this.area = area;
    if (!area || typeof ResizeObserver === 'undefined') return;
    this.observer = new ResizeObserver(() => this.apply());
    this.observer.observe(area);
    if (area.firstElementChild) this.observer.observe(area.firstElementChild);
  }

  hostDisconnected(): void {
    this.stop();
    this.area = null;
  }

  private stop(): void {
    this.observer?.disconnect();
    this.observer = null;
  }

  private apply(): void {
    const area = this.area;
    if (!area) return;
    const tabIndex = String(timelineTabIndex(area));
    if (area.getAttribute('tabindex') !== tabIndex) area.setAttribute('tabindex', tabIndex);
  }
}
