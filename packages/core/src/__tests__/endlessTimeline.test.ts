import { describe, it, expect } from 'vitest';
import { endlessTimelineEnd } from '../endlessTimeline';

describe('endlessTimelineEnd (#851)', () => {
  it('ends one to two visible widths past the reach, in steps of the visible width', () => {
    // 10 s visible: a reach of 10 s (the view at 0) draws to 30 s.
    expect(endlessTimelineEnd(10, 10)).toBe(30);
    expect(endlessTimelineEnd(19.99, 10)).toBe(30);
    expect(endlessTimelineEnd(20, 10)).toBe(40);
    expect(endlessTimelineEnd(0, 10)).toBe(20);
  });

  it('is always more than one visible width past the reach', () => {
    for (const reach of [0, 0.4, 3, 9.999, 10, 57.25, 1234.5]) {
      for (const visible of [0.5, 7, 10, 93.75]) {
        const end = endlessTimelineEnd(reach, visible);
        expect(end - reach).toBeGreaterThan(visible);
        expect(end - reach).toBeLessThanOrEqual(2 * visible);
      }
    }
  });

  it('changes only when the reach crosses a step', () => {
    const ends = [21, 22.5, 28, 29.9].map((reach) => endlessTimelineEnd(reach, 10));
    expect(new Set(ends).size).toBe(1);
  });

  it('is the reach itself while nothing is visible yet (no width measured)', () => {
    expect(endlessTimelineEnd(12, 0)).toBe(12);
    expect(endlessTimelineEnd(12, Number.NaN)).toBe(12);
  });

  it('treats a reach that is not a finite number above 0 as 0', () => {
    expect(endlessTimelineEnd(Number.NaN, 10)).toBe(20);
    expect(endlessTimelineEnd(-5, 10)).toBe(20);
    expect(endlessTimelineEnd(Infinity, 10)).toBe(20);
  });
});
