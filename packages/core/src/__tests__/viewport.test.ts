import { describe, it, expect, vi } from 'vitest';
import {
  calculateViewportBounds,
  getVisibleChunkIndices,
  initialViewportWidth,
  SERVER_WINDOW_WIDTH,
  initialVisibleRange,
  shouldUpdateViewport,
  visibleChunkRange,
} from '../viewport';

describe('calculateViewportBounds', () => {
  it('includes buffer on both sides', () => {
    const result = calculateViewportBounds(500, 1000);
    expect(result.visibleStart).toBe(0); // max(0, 500 - 1500)
    expect(result.visibleEnd).toBe(3000); // 500 + 1000 + 1500
  });

  it('clamps visibleStart to 0', () => {
    const result = calculateViewportBounds(100, 1000);
    expect(result.visibleStart).toBe(0);
  });

  it('respects custom buffer ratio', () => {
    const result = calculateViewportBounds(5000, 1000, 2.0);
    expect(result.visibleStart).toBe(3000);
    expect(result.visibleEnd).toBe(8000);
  });
});

describe('getVisibleChunkIndices', () => {
  it('returns all chunks when viewport covers everything', () => {
    const result = getVisibleChunkIndices(3000, 1000, 0, 5000);
    expect(result).toEqual([0, 1, 2]);
  });

  it('filters out chunks outside viewport', () => {
    const result = getVisibleChunkIndices(5000, 1000, 1500, 3500);
    expect(result).toEqual([1, 2, 3]);
  });

  it('handles partial last chunk', () => {
    const result = getVisibleChunkIndices(2500, 1000, 0, 5000);
    expect(result).toEqual([0, 1, 2]);
  });

  it('returns empty array for zero width', () => {
    const result = getVisibleChunkIndices(0, 1000, 0, 5000);
    expect(result).toEqual([]);
  });

  it('includes partially visible chunks at viewport edges', () => {
    expect(getVisibleChunkIndices(5000, 1000, 999, 1001)).toEqual([0, 1]);
  });

  it('excludes chunks that only touch the viewport boundary', () => {
    expect(getVisibleChunkIndices(5000, 1000, 1000, 2000)).toEqual([1]);
  });

  it('returns empty array when the viewport is before or after all content', () => {
    expect(getVisibleChunkIndices(5000, 1000, -500, -100)).toEqual([]);
    expect(getVisibleChunkIndices(5000, 1000, 6000, 7000)).toEqual([]);
  });

  it('handles originX offset', () => {
    expect(getVisibleChunkIndices(3000, 1000, 0, 3500, 2000)).toEqual([0, 1]);
  });

  it('excludes offset content entirely outside the viewport', () => {
    expect(getVisibleChunkIndices(3000, 1000, 0, 1000, 5000)).toEqual([]);
  });

  it('ends the last chunk at totalWidth', () => {
    expect(getVisibleChunkIndices(2500, 1000, 2400, 2900)).toEqual([2]);
    expect(getVisibleChunkIndices(2500, 1000, 2500, 3000)).toEqual([]);
  });

  it('gives an empty range for bounds that are not finite numbers', () => {
    expect(getVisibleChunkIndices(3000, 1000, -Infinity, Infinity)).toEqual([]);
    expect(getVisibleChunkIndices(3000, 1000, NaN, 2000)).toEqual([]);
    expect(getVisibleChunkIndices(3000, 1000, 0, NaN)).toEqual([]);
    expect(getVisibleChunkIndices(3000, 1000, 0, Infinity)).toEqual([]);
    expect(getVisibleChunkIndices(3000, 1000, -Infinity, 2000)).toEqual([]);
  });
});

describe('visibleChunkRange', () => {
  it('returns inclusive first and last indices', () => {
    expect(visibleChunkRange(5000, 1000, 1500, 3500)).toEqual({ first: 1, last: 3 });
  });

  it('returns null for invalid sizes and non-finite arguments', () => {
    expect(visibleChunkRange(0, 1000, 0, 100)).toBeNull();
    expect(visibleChunkRange(3000, 0, 0, 100)).toBeNull();
    expect(visibleChunkRange(Infinity, 1000, 0, 100)).toBeNull();
    expect(visibleChunkRange(3000, 1000, 0, 100, NaN)).toBeNull();
  });

  it('does work bounded by the visible range, not the width', () => {
    const t0 = performance.now();
    const range = visibleChunkRange(1e300, 1000, 5e299, 5e299 + 3000);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(range).not.toBeNull();
    expect(range!.last - range!.first).toBeLessThanOrEqual(4);
  });
});

describe('getVisibleChunkIndices at huge widths', () => {
  it('ends, with a handful of entries, past 2^53', () => {
    const t0 = performance.now();
    const indices = getVisibleChunkIndices(1e300, 1000, 5e299, 5e299 + 3000);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(indices.length).toBeLessThanOrEqual(5);
  });
});

describe('initialVisibleRange', () => {
  it('spans the window plus the overscan on the right', () => {
    expect(initialVisibleRange(1000)).toEqual({ visibleStart: 0, visibleEnd: 2500 });
  });

  it('takes the window from initialViewportWidth without an argument', () => {
    vi.stubGlobal('window', { innerWidth: 800 });
    try {
      expect(initialViewportWidth()).toBe(800);
      expect(initialVisibleRange()).toEqual({ visibleStart: 0, visibleEnd: 2000 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('initialViewportWidth', () => {
  it('is 1024 where there is no window', () => {
    expect(typeof window).toBe('undefined');
    expect(SERVER_WINDOW_WIDTH).toBe(1024);
    expect(initialViewportWidth()).toBe(SERVER_WINDOW_WIDTH);
    expect(initialVisibleRange()).toEqual({ visibleStart: 0, visibleEnd: 2560 });
  });
});

describe('shouldUpdateViewport', () => {
  it('returns false for small scroll changes', () => {
    expect(shouldUpdateViewport(100, 150)).toBe(false);
  });

  it('returns true for scroll changes above threshold', () => {
    expect(shouldUpdateViewport(100, 250)).toBe(true);
  });

  it('respects custom threshold', () => {
    expect(shouldUpdateViewport(100, 140, 50)).toBe(false);
    expect(shouldUpdateViewport(100, 160, 50)).toBe(true);
  });
});
