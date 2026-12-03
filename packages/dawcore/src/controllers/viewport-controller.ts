import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { getVisibleChunkIndices } from '../utils/viewport';

export { getVisibleChunkIndices };

const OVERSCAN_MULTIPLIER = 1.5;
const SCROLL_THRESHOLD = 100;

export class ViewportController implements ReactiveController {
  private _host: ReactiveControllerHost & HTMLElement;
  private _scrollContainer: HTMLElement | null = null;
  private _lastScrollLeft = 0;
  private _resizeObserver: ResizeObserver | null = null;
  /** The scroll listener on `_scrollContainer`, aborted when it is replaced or the host disconnects. */
  private _scrollListener: AbortController | null = null;

  // Permissive defaults: render everything until scroll container is attached
  visibleStart = -Infinity;
  visibleEnd = Infinity;
  containerWidth = 0;
  /** The scroll container's height as last measured: after the host's first
   *  render, at an attach and at a resize; null until the first of these.
   *  Nothing here uses it; a change asks the host to render while
   *  `rendersOnHeightChange` says the host draws something from it. A host that
   *  draws from the height reads THIS value, never the container's
   *  `clientHeight`: a render between a layout change and the observer's
   *  callback would draw from a height the observer's comparison never held,
   *  so a container back at its reported height is no change and nothing asks
   *  for the render that would replace the drawing. */
  containerHeight: number | null = null;
  /** Whether the host currently draws from `containerHeight` (the editor: the
   *  empty beats grid). False by default: only width changes render. */
  rendersOnHeightChange: () => boolean = () => false;

  constructor(host: ReactiveControllerHost & HTMLElement) {
    this._host = host;
    host.addController(this);
  }

  /** CSS selector for the scroll container inside the host's Shadow DOM. */
  scrollSelector = '';

  hostConnected() {
    // Defer to allow Shadow DOM to render before querying
    requestAnimationFrame(() => {
      if (!this._host.isConnected) return;
      const container = this.scrollSelector
        ? (this._host.shadowRoot?.querySelector(this.scrollSelector) as HTMLElement)
        : this._host;
      if (container) {
        this._attachScrollContainer(container);
      } else if (this.scrollSelector) {
        console.warn(
          '[dawcore] ViewportController: scroll container not found for "' +
            this.scrollSelector +
            '"'
        );
      }
    });
  }

  /** Measure the height once the host has rendered its container, without
   *  waiting for the frame of the attach: a host connected inside an animation
   *  frame would otherwise paint one frame before it is measured. */
  hostUpdated() {
    if (this.containerHeight !== null || !this.scrollSelector) return;
    const container = this._host.shadowRoot?.querySelector(this.scrollSelector);
    if (!container) return;
    this.containerHeight = container.clientHeight;
    if (this.rendersOnHeightChange()) this._host.requestUpdate();
  }

  hostDisconnected() {
    this._scrollListener?.abort();
    this._scrollListener = null;
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._scrollContainer = null;
  }

  private _attachScrollContainer(container: HTMLElement) {
    this._scrollListener?.abort();
    this._resizeObserver?.disconnect();
    this._scrollContainer = container;
    this._scrollListener = new AbortController();
    container.addEventListener('scroll', this._onScroll, {
      passive: true,
      signal: this._scrollListener.signal,
    });
    this._update(container.scrollLeft, container.clientWidth);
    this.containerHeight = container.clientHeight;
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => {
        if (!this._scrollContainer) return;
        const width = this._scrollContainer.clientWidth;
        const height = this._scrollContainer.clientHeight;
        const widthChanged = width !== this.containerWidth;
        const heightChanged = height !== this.containerHeight;
        this.containerHeight = height;
        if (widthChanged) this._update(this._scrollContainer.scrollLeft, width);
        if (widthChanged || (heightChanged && this.rendersOnHeightChange())) {
          this._host.requestUpdate();
        }
      });
      this._resizeObserver.observe(container);
    }
    this._host.requestUpdate();
  }

  private _onScroll = () => {
    if (!this._scrollContainer) return;
    const { scrollLeft, clientWidth } = this._scrollContainer;
    if (Math.abs(scrollLeft - this._lastScrollLeft) >= SCROLL_THRESHOLD) {
      this._update(scrollLeft, clientWidth);
      this._host.requestUpdate();
    }
  };

  private _update(scrollLeft: number, containerWidth: number) {
    this._lastScrollLeft = scrollLeft;
    this.containerWidth = containerWidth;
    const buffer = containerWidth * OVERSCAN_MULTIPLIER;
    this.visibleStart = scrollLeft - buffer;
    this.visibleEnd = scrollLeft + containerWidth + buffer;
  }
}
