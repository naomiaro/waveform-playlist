import React, { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useVisibleChunkIndices, ScrollViewportProvider } from '../contexts/ScrollViewport';
import { initialVisibleRange, SERVER_WINDOW_WIDTH } from '@waveform-playlist/core';

// Mock a scroll container element with configurable scrollLeft and clientWidth
function createMockContainer(scrollLeft: number, clientWidth: number): HTMLElement {
  const el = document.createElement('div');
  Object.defineProperty(el, 'scrollLeft', { value: scrollLeft, writable: true });
  Object.defineProperty(el, 'clientWidth', { value: clientWidth, writable: true });
  return el;
}

// Wrapper that provides a ScrollViewportProvider with a mock container
function createWrapper(scrollLeft: number, clientWidth: number) {
  const container = createMockContainer(scrollLeft, clientWidth);
  const containerRef = { current: container };

  // Mock ResizeObserver since jsdom doesn't support it
  const originalRO = globalThis.ResizeObserver;
  globalThis.ResizeObserver = vi.fn().mockImplementation(function () {
    return {
      observe: vi.fn(),
      unobserve: vi.fn(),
      disconnect: vi.fn(),
    };
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <ScrollViewportProvider containerRef={containerRef}>{children}</ScrollViewportProvider>
  );

  return { wrapper, cleanup: () => (globalThis.ResizeObserver = originalRO) };
}

describe('useVisibleChunkIndices', () => {
  let rafCallbacks: FrameRequestCallback[];
  let originalRAF: typeof requestAnimationFrame;
  let originalCAF: typeof cancelAnimationFrame;

  beforeEach(() => {
    rafCallbacks = [];
    originalRAF = globalThis.requestAnimationFrame;
    originalCAF = globalThis.cancelAnimationFrame;
    // Synchronous RAF: collect callbacks and flush immediately
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    globalThis.cancelAnimationFrame = vi.fn();
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = originalRAF;
    globalThis.cancelAnimationFrame = originalCAF;
  });

  describe('without a ScrollViewportProvider: the initial range, 2.5 window widths from 0', () => {
    const innerWidth = window.innerWidth;
    afterEach(() => {
      Object.defineProperty(window, 'innerWidth', { value: innerWidth, configurable: true });
    });

    it('returns the chunks of the first 2.5 window widths', () => {
      // [0, 2500): chunks 0, 1 and 2 of 10.
      Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
      const { result } = renderHook(() => useVisibleChunkIndices(10_000, 1000));
      expect(result.current).toEqual([0, 1, 2]);
    });

    it('follows the window width', () => {
      // [0, 2000): chunks 0 and 1.
      Object.defineProperty(window, 'innerWidth', { value: 800, configurable: true });
      const { result } = renderHook(() => useVisibleChunkIndices(10_000, 1000));
      expect(result.current).toEqual([0, 1]);
    });

    it('returns no chunk for content that starts past the initial range', () => {
      // Global [5000, 8000) against [0, 2500).
      Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
      const { result } = renderHook(() => useVisibleChunkIndices(3000, 1000, 5000));
      expect(result.current).toEqual([]);
    });

    it('returns, with a few chunks, for a width of 1e300 px', () => {
      Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
      const { result } = renderHook(() => useVisibleChunkIndices(1e300, 1000));
      expect(result.current).toEqual([0, 1, 2]);
    });

    it('returns no chunk for a width that is not finite', () => {
      const { result } = renderHook(() => useVisibleChunkIndices(Infinity, 1000));
      expect(result.current).toEqual([]);
    });
  });

  describe('on the server: a fixed range, 2.5 × 1024 px from 0', () => {
    const innerWidth = window.innerWidth;
    afterEach(() => {
      Object.defineProperty(window, 'innerWidth', { value: innerWidth, configurable: true });
    });

    // The server snapshot is what a server render and the hydrating render
    // use; it must not read the client's window, or the markup differs.
    it('renders the same chunks on the server whatever the window width', () => {
      const Chunks = () => <>{useVisibleChunkIndices(10_000, 1000).join(',')}</>;
      const rendered = [400, 4000].map((width) => {
        Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
        return renderToString(<Chunks />);
      });
      // 2.5 × 1024 px: chunks 0, 1 and 2.
      expect(rendered).toEqual(['0,1,2', '0,1,2']);
    });

    it('renders the same chunks on the server under a provider', () => {
      const Chunks = () => <>{useVisibleChunkIndices(10_000, 1000).join(',')}</>;
      const containerRef = { current: null };
      const rendered = [400, 4000].map((width) => {
        Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
        return renderToString(
          <ScrollViewportProvider containerRef={containerRef}>
            <Chunks />
          </ScrollViewportProvider>
        );
      });
      expect(rendered).toEqual(['0,1,2', '0,1,2']);
    });

    it("the server's window is core's SERVER_WINDOW_WIDTH, with and without a provider", async () => {
      // The module is loaded with a window of 400 px, so a range read from the
      // window when the module loads (jsdom's default is 1024) fails too.
      // 1 px chunks: the count is the range's end, so 1000 (2500 chunks) and
      // core's 1024 (2560) differ.
      Object.defineProperty(window, 'innerWidth', { value: 400, configurable: true });
      vi.resetModules();
      const fresh = await import('../contexts/ScrollViewport');
      const Count = () => <>{fresh.useVisibleChunkIndices(10_000, 1).length}</>;
      const expected = String(Math.ceil(initialVisibleRange(SERVER_WINDOW_WIDTH).visibleEnd));
      expect(renderToString(<Count />)).toBe(expected);
      expect(
        renderToString(
          <fresh.ScrollViewportProvider containerRef={{ current: null }}>
            <Count />
          </fresh.ScrollViewportProvider>
        )
      ).toBe(expected);
    });
  });

  it('returns visible chunks for clip at origin 0', () => {
    // Container at scroll=0, width=1000 → visibleStart=0, visibleEnd=1000+1500=2500
    const { wrapper, cleanup } = createWrapper(0, 1000);
    try {
      const { result } = renderHook(() => useVisibleChunkIndices(5000, 1000, 0), { wrapper });

      // Flush RAF to trigger initial measurement
      for (const cb of rafCallbacks) cb(0);

      // With viewport [0, 2500], chunks 0,1,2 should be visible (0-1000, 1000-2000, 2000-3000)
      expect(result.current).toEqual([0, 1, 2]);
    } finally {
      cleanup();
    }
  });

  it('returns visible chunks for clip at non-zero origin (the bug scenario)', () => {
    // Container scrolled to 5000, width=1000
    // visibleStart = max(0, 5000-1500) = 3500
    // visibleEnd = 5000 + 1000 + 1500 = 7500
    const { wrapper, cleanup } = createWrapper(5000, 1000);
    try {
      // Clip starts at pixel 5000, has 3000px of content (3 chunks)
      const { result } = renderHook(() => useVisibleChunkIndices(3000, 1000, 5000), { wrapper });

      for (const cb of rafCallbacks) cb(0);

      // Chunk 0: local [0, 1000) → global [5000, 6000) — inside [3500, 7500] ✓
      // Chunk 1: local [1000, 2000) → global [6000, 7000) — inside [3500, 7500] ✓
      // Chunk 2: local [2000, 3000) → global [7000, 8000) — 7000 < 7500, so visible ✓
      expect(result.current).toEqual([0, 1, 2]);
    } finally {
      cleanup();
    }
  });

  it('culls chunks when clip is entirely outside viewport', () => {
    // Viewport centered at scroll=0, width=1000 → visibleStart=0, visibleEnd=2500
    const { wrapper, cleanup } = createWrapper(0, 1000);
    try {
      // Clip at origin 10000 — way past the viewport
      const { result } = renderHook(() => useVisibleChunkIndices(2000, 1000, 10000), { wrapper });

      for (const cb of rafCallbacks) cb(0);

      // Global positions: [10000, 11000) and [11000, 12000) — both outside [0, 2500]
      expect(result.current).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it('shows partially visible clip (only some chunks in viewport)', () => {
    // Viewport: scroll=4000, width=1000 → visibleStart=2500, visibleEnd=6500
    const { wrapper, cleanup } = createWrapper(4000, 1000);
    try {
      // Clip at origin 3000, 5000px wide (5 chunks)
      const { result } = renderHook(() => useVisibleChunkIndices(5000, 1000, 3000), { wrapper });

      for (const cb of rafCallbacks) cb(0);

      // Chunk 0: global [3000, 4000) — inside [2500, 6500] ✓
      // Chunk 1: global [4000, 5000) — inside ✓
      // Chunk 2: global [5000, 6000) — inside ✓
      // Chunk 3: global [6000, 7000) — 6000 < 6500, so visible ✓
      // Chunk 4: global [7000, 8000) — 7000 >= 6500, culled ✗
      expect(result.current).toEqual([0, 1, 2, 3]);
    } finally {
      cleanup();
    }
  });

  it('handles originX=0 identically to omitting originX', () => {
    const { wrapper, cleanup } = createWrapper(0, 1000);
    try {
      const { result: withOrigin } = renderHook(() => useVisibleChunkIndices(5000, 1000, 0), {
        wrapper,
      });
      const { result: withoutOrigin } = renderHook(() => useVisibleChunkIndices(5000, 1000), {
        wrapper,
      });

      for (const cb of rafCallbacks) cb(0);

      expect(withOrigin.current).toEqual(withoutOrigin.current);
    } finally {
      cleanup();
    }
  });
});
