import type { ReactiveController, ReactiveControllerHost } from 'lit';
import {
  calculateViewportBounds,
  initialVisibleRange,
  shouldUpdateViewport,
} from '@waveform-playlist/core';

export class ViewportController implements ReactiveController {
  private _host: ReactiveControllerHost & HTMLElement;
  private _scrollContainer: HTMLElement | null = null;
  private _lastScrollLeft = 0;
  private _resizeObserver: ResizeObserver | null = null;
  /** The scroll listener on `_scrollContainer`, aborted when it is replaced or the host disconnects. */
  private _scrollListener: AbortController | null = null;

  // Until a scroll container is attached: the range a first screen needs.
  visibleStart = initialVisibleRange().visibleStart;
  visibleEnd = initialVisibleRange().visibleEnd;
  containerWidth = 0;
  /** The scroll container's height at the last attach or resize; null while
   *  no container is attached (before the first attach, and after a
   *  disconnect). Nothing here uses it; a change asks the host to render while
   *  `rendersOnHeightChange` says the host draws something from it. While this
   *  is a number, a host that draws from the height reads THIS value, never the
   *  container's `clientHeight`: a render between a layout change and the
   *  observer's callback would draw from a height the observer's comparison
   *  never held, so a container back at its reported height is no change and
   *  nothing asks for the render that would replace the drawing. While it is
   *  null nothing compares, and the attach that ends that state measures and
   *  asks for a render, so the host may read the container itself. */
  containerHeight: number | null = null;
  /** Whether the host currently draws from `containerHeight` (the editor: the
   *  empty beats grid). False by default: only width changes render. */
  rendersOnHeightChange: () => boolean = () => false;

  /** Called for each scroll that asks the host for no render: one below the threshold. */
  onSmallScroll: () => void = () => {};

  constructor(host: ReactiveControllerHost & HTMLElement) {
    this._host = host;
    host.addController(this);
  }

  /** The scroll container's scrollLeft at the last update: on attach, on a
   *  width change, and on a scroll of at least the threshold since the one
   *  before. 0 before a container is attached. */
  get scrollLeft(): number {
    return this._lastScrollLeft;
  }

  /** The scroll container's scrollLeft now, which `scrollLeft` can be up to the
   *  threshold behind. Reading it can lay out the page. */
  get liveScrollLeft(): number {
    return this._scrollContainer?.scrollLeft ?? this._lastScrollLeft;
  }

  /** True between attaching a scroll container and `hostDisconnected`:
   *  `visibleStart` and `visibleEnd` are then measured, not the initial range. */
  get attached(): boolean {
    return this._scrollContainer !== null;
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

  hostDisconnected() {
    this._scrollListener?.abort();
    this._scrollListener = null;
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._scrollContainer = null;
    this.containerHeight = null;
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
    if (shouldUpdateViewport(this._lastScrollLeft, scrollLeft)) {
      this._update(scrollLeft, clientWidth);
      this._host.requestUpdate();
    } else {
      this.onSmallScroll();
    }
  };

  private _update(scrollLeft: number, containerWidth: number) {
    this._lastScrollLeft = scrollLeft;
    this.containerWidth = containerWidth;
    const { visibleStart, visibleEnd } = calculateViewportBounds(scrollLeft, containerWidth);
    this.visibleStart = visibleStart;
    this.visibleEnd = visibleEnd;
  }
}
