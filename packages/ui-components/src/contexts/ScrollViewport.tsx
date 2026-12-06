import React, {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
  useSyncExternalStore,
  ReactNode,
} from 'react';
import {
  VIEWPORT_OVERSCAN,
  VIEWPORT_SCROLL_THRESHOLD,
  calculateViewportBounds,
  getVisibleChunkIndices,
  initialVisibleRange,
} from '@waveform-playlist/core';

/** Window width assumed where there is no window: a server render, and the render that hydrates it. */
const SERVER_WINDOW_WIDTH = 1024;

export interface ScrollViewport {
  scrollLeft: number;
  containerWidth: number;
  /** Left edge of the rendering window in pixels. Includes an over-scan buffer of `VIEWPORT_OVERSCAN` (1.5) container widths to the left of the visible area. */
  visibleStart: number;
  /** Right edge of the rendering window in pixels. Includes an over-scan buffer of `VIEWPORT_OVERSCAN` (1.5) container widths to the right of the visible area. */
  visibleEnd: number;
}

/**
 * External store for viewport state. Using useSyncExternalStore instead of
 * React context state allows consumers to use selectors — they only re-render
 * when their derived value changes, not on every viewport update.
 */
class ViewportStore {
  private _state: ScrollViewport | null;
  private _listeners = new Set<() => void>();
  private _notifyRafId: number | null = null;

  constructor(containerEl?: HTMLElement | null) {
    // Seed with the container's width when its ref is already set, otherwise
    // estimate from window.innerWidth. Inside WaveformFrame the ref is not set
    // yet (the store is made in the provider's first render, before the scroll
    // area's ref is attached), so the seed there is window.innerWidth.
    const width =
      containerEl?.clientWidth ??
      (typeof window !== 'undefined' ? window.innerWidth : SERVER_WINDOW_WIDTH);
    this._state = { scrollLeft: 0, containerWidth: width, ...initialVisibleRange(width) };
  }

  subscribe = (callback: () => void): (() => void) => {
    this._listeners.add(callback);
    return () => this._listeners.delete(callback);
  };

  getSnapshot = (): ScrollViewport | null => this._state;

  /**
   * Update viewport state. Applies a scroll threshold (`VIEWPORT_SCROLL_THRESHOLD`,
   * 100 px) to skip updates that don't affect chunk visibility (1000px chunks
   * with an overscan buffer of `VIEWPORT_OVERSCAN` container widths).
   * Only notifies listeners when the state actually changes.
   *
   * Listener notification is deferred by one frame via requestAnimationFrame
   * to avoid conflicting with React 19's concurrent rendering. When React
   * time-slices a render across frames, synchronous useSyncExternalStore
   * notifications can trigger "Should not already be working" errors.
   */
  update(scrollLeft: number, containerWidth: number): void {
    // Skip update if scroll hasn't moved enough to matter for chunk visibility.
    if (
      this._state &&
      this._state.containerWidth === containerWidth &&
      Math.abs(this._state.scrollLeft - scrollLeft) < VIEWPORT_SCROLL_THRESHOLD
    ) {
      return;
    }

    this._state = {
      scrollLeft,
      containerWidth,
      ...calculateViewportBounds(scrollLeft, containerWidth, VIEWPORT_OVERSCAN),
    };

    // Defer listener notification to the next frame so it doesn't fire
    // during React's concurrent render time-slice. getSnapshot() returns
    // the new state immediately, so React picks it up on the next render.
    if (this._notifyRafId === null) {
      this._notifyRafId = requestAnimationFrame(() => {
        this._notifyRafId = null;
        for (const listener of this._listeners) {
          listener();
        }
      });
    }
  }

  cancelPendingNotification(): void {
    if (this._notifyRafId !== null) {
      cancelAnimationFrame(this._notifyRafId);
      this._notifyRafId = null;
    }
  }
}

const ViewportStoreContext = createContext<ViewportStore | null>(null);

// Stable no-op subscribe for when no provider exists
const EMPTY_SUBSCRIBE = () => () => {};
const NULL_SNAPSHOT = () => null;

/**
 * The visible range of a server render and of the hydrating render that must
 * match it: a fixed window width, independent of `window`. The client's own
 * snapshot (the store's, or `initialVisibleRange()` without a provider) takes
 * over after hydration.
 */
const SERVER_VISIBLE_RANGE = initialVisibleRange(SERVER_WINDOW_WIDTH);

type ScrollViewportProviderProps = {
  containerRef: React.RefObject<HTMLElement | null>;
  children: ReactNode;
};

export const ScrollViewportProvider = ({ containerRef, children }: ScrollViewportProviderProps) => {
  const storeRef = useRef<ViewportStore | null>(null);
  if (storeRef.current === null) {
    storeRef.current = new ViewportStore(containerRef.current);
  }
  const store = storeRef.current;
  const rafIdRef = useRef<number | null>(null);

  const measure = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    store.update(el.scrollLeft, el.clientWidth);
  }, [containerRef, store]);

  const scheduleUpdate = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      measure();
    });
  }, [measure]);

  // Measure the container in the commit of the first render. That render used
  // the seeded width (see ViewportStore); this replaces it with the
  // container's own, and when that changes the state, update() tells the
  // listeners on the next animation frame. Without it, the first measurement
  // waits for the ResizeObserver set up below.
  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Scroll listener throttled via requestAnimationFrame
    el.addEventListener('scroll', scheduleUpdate, { passive: true });

    // ResizeObserver for container width changes
    const resizeObserver = new ResizeObserver(() => {
      scheduleUpdate();
    });
    resizeObserver.observe(el);

    return () => {
      el.removeEventListener('scroll', scheduleUpdate);
      resizeObserver.disconnect();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      store.cancelPendingNotification();
    };
  }, [containerRef, scheduleUpdate, store]);

  return <ViewportStoreContext value={store}>{children}</ViewportStoreContext>;
};

/**
 * Full viewport hook — re-renders on every viewport update (after threshold).
 * Use useScrollViewportSelector() instead when you only need derived state.
 */
export const useScrollViewport = (): ScrollViewport | null => {
  const store = use(ViewportStoreContext);
  return useSyncExternalStore(
    store ? store.subscribe : EMPTY_SUBSCRIBE,
    store ? store.getSnapshot : NULL_SNAPSHOT,
    NULL_SNAPSHOT
  );
};

/**
 * Selector hook — only re-renders when the selector's return value changes
 * (compared via Object.is). Return primitive values (strings, numbers) for
 * best results, since objects/arrays create new references each call.
 *
 * Example: compute visible chunk key so the component only re-renders when
 * the set of visible chunks actually changes, not on every scroll update.
 */
export function useScrollViewportSelector<T>(selector: (viewport: ScrollViewport | null) => T): T {
  const store = use(ViewportStoreContext);
  return useSyncExternalStore(
    store ? store.subscribe : EMPTY_SUBSCRIBE,
    () => selector(store ? store.getSnapshot() : null),
    () => selector(null)
  );
}

/**
 * Returns the indices of canvas chunks that are currently visible (plus overscan buffer).
 * Only triggers a re-render when the set of visible chunks changes, not on every scroll pixel.
 * The work is bounded by the visible range, not by the number of chunks. Without a
 * `ScrollViewportProvider` above, the visible range is core's `initialVisibleRange()`:
 * the first 2.5 window widths from pixel 0. A server render (and the hydrating
 * render) uses the first 2.5 × 1024 px, whatever the window. A width that is
 * not a finite number above 0 has no visible chunk.
 *
 * @param totalWidth Total width in CSS pixels of the content being chunked.
 * @param chunkWidth Width of each chunk in CSS pixels (typically MAX_CANVAS_WIDTH, 1000).
 * @param originX Pixel offset of this content's origin within the global scroll container.
 *   Clips not starting at position 0 must provide their left offset so chunk visibility
 *   is computed in global viewport coordinates. Defaults to 0 (e.g., TimeScale).
 */
export function useVisibleChunkIndices(
  totalWidth: number,
  chunkWidth: number,
  originX: number = 0
): number[] {
  const store = use(ViewportStoreContext);
  // Core's visibleChunkRange, enumerated: the chunks are in local
  // coordinates, the range in the scroll container's (hence originX).
  const keyOf = ({ visibleStart, visibleEnd }: { visibleStart: number; visibleEnd: number }) =>
    getVisibleChunkIndices(totalWidth, chunkWidth, visibleStart, visibleEnd, originX).join(',');
  const visibleChunkKey = useSyncExternalStore(
    store ? store.subscribe : EMPTY_SUBSCRIBE,
    () => keyOf(store?.getSnapshot() ?? initialVisibleRange()),
    () => keyOf(SERVER_VISIBLE_RANGE)
  );

  // Memoize on the key string so the returned array is referentially stable
  // between renders — safe to use directly in useLayoutEffect dependency arrays.
  return useMemo(
    () => (visibleChunkKey ? visibleChunkKey.split(',').map(Number) : []),
    [visibleChunkKey]
  );
}
