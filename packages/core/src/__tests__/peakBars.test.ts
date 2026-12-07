import { describe, it, expect, vi } from 'vitest';
import {
  addBarToPath,
  aggregatePeaks,
  barStep,
  calculateBarRects,
  calculateFirstBarPosition,
  scalePeakByGain,
} from '../peakBars';

/**
 * Helper: builds an Int16Array of interleaved [min, max] peak pairs.
 */
function makePeaks(pairs: [min: number, max: number][]): Int16Array {
  const arr = new Int16Array(pairs.length * 2);
  pairs.forEach(([min, max], i) => {
    arr[i * 2] = min;
    arr[i * 2 + 1] = max;
  });
  return arr;
}

/**
 * Helper: builds an Int8Array of interleaved [min, max] peak pairs.
 */
function makePeaks8(pairs: [min: number, max: number][]): Int8Array {
  const arr = new Int8Array(pairs.length * 2);
  pairs.forEach(([min, max], i) => {
    arr[i * 2] = min;
    arr[i * 2 + 1] = max;
  });
  return arr;
}

describe('aggregatePeaks', () => {
  it('returns a single peak normalized by 16-bit depth', () => {
    // 16-bit maxValue = 32768
    const data = makePeaks([[-16384, 16384]]);
    const result = aggregatePeaks(data, 16, 0, 1);
    expect(result).toEqual({ min: -0.5, max: 0.5 });
  });

  it('aggregates multiple peaks (barWidth=4): min-of-mins / max-of-maxes', () => {
    const data = makePeaks([
      [-100, 200],
      [-300, 150],
      [-50, 400],
      [-200, 100],
    ]);
    const result = aggregatePeaks(data, 16, 0, 4);
    expect(result).not.toBeNull();
    // min-of-mins = -300/32768, max-of-maxes = 400/32768
    expect(result!.min).toBeCloseTo(-300 / 32768);
    expect(result!.max).toBeCloseTo(400 / 32768);
  });

  it('aggregates 2 peaks correctly', () => {
    const data = makePeaks([
      [-1000, 2000],
      [-3000, 1000],
    ]);
    const result = aggregatePeaks(data, 16, 0, 2);
    expect(result).not.toBeNull();
    expect(result!.min).toBeCloseTo(-3000 / 32768);
    expect(result!.max).toBeCloseTo(2000 / 32768);
  });

  it('returns null when startIndex is out of bounds', () => {
    const data = makePeaks([[-100, 200]]);
    expect(aggregatePeaks(data, 16, 5, 10)).toBeNull();
  });

  it('handles partial range when endIndex exceeds data length', () => {
    const data = makePeaks([
      [-100, 200],
      [-500, 300],
    ]);
    // endIndex=10 but only 2 peaks exist — aggregates both
    const result = aggregatePeaks(data, 16, 0, 10);
    expect(result).not.toBeNull();
    expect(result!.min).toBeCloseTo(-500 / 32768);
    expect(result!.max).toBeCloseTo(300 / 32768);
  });

  it('normalizes by 128 for 8-bit depth', () => {
    const data = makePeaks8([[-64, 64]]);
    const result = aggregatePeaks(data, 8, 0, 1);
    expect(result).toEqual({ min: -0.5, max: 0.5 });
  });

  it('handles negative peak values correctly', () => {
    const data = makePeaks([
      [-32000, -100],
      [-20000, -50],
    ]);
    const result = aggregatePeaks(data, 16, 0, 2);
    expect(result).not.toBeNull();
    expect(result!.min).toBeCloseTo(-32000 / 32768);
    expect(result!.max).toBeCloseTo(-50 / 32768);
  });

  it('returns zeros for all-zero peaks', () => {
    const data = makePeaks([
      [0, 0],
      [0, 0],
    ]);
    const result = aggregatePeaks(data, 16, 0, 2);
    expect(result).toEqual({ min: 0, max: 0 });
  });

  it('aggregates a sub-range starting mid-array', () => {
    const data = makePeaks([
      [-100, 100],
      [-200, 500],
      [-800, 300],
      [-50, 50],
    ]);
    // Aggregate peaks at indices 1 and 2 only
    const result = aggregatePeaks(data, 16, 1, 3);
    expect(result).not.toBeNull();
    expect(result!.min).toBeCloseTo(-800 / 32768);
    expect(result!.max).toBeCloseTo(500 / 32768);
  });

  it('returns a single peak when startIndex equals endIndex - 1', () => {
    const data = makePeaks([
      [-100, 100],
      [-200, 500],
    ]);
    const result = aggregatePeaks(data, 16, 1, 2);
    expect(result).not.toBeNull();
    expect(result!.min).toBeCloseTo(-200 / 32768);
    expect(result!.max).toBeCloseTo(500 / 32768);
  });
});

describe('calculateBarRects', () => {
  const halfHeight = 40; // waveHeight=80

  it('normal mode: single rect covering peak region', () => {
    const rects = calculateBarRects(10, 3, halfHeight, -0.5, 0.5, 'normal');
    expect(rects).toHaveLength(1);
    // max = |0.5 * 40| = 20, min = |-0.5 * 40| = 20
    // y = 40 - 20 = 20, height = 20 + 20 = 40
    expect(rects[0]).toEqual({ x: 10, y: 20, width: 3, height: 40 });
  });

  it('inverted mode: two rects (top gap + bottom gap)', () => {
    const rects = calculateBarRects(10, 3, halfHeight, -0.5, 0.5, 'inverted');
    expect(rects).toHaveLength(2);
    // Top gap: y=0, height=40-20=20
    expect(rects[0]).toEqual({ x: 10, y: 0, width: 3, height: 20 });
    // Bottom gap: y=40+20=60, height=40-20=20
    expect(rects[1]).toEqual({ x: 10, y: 60, width: 3, height: 20 });
  });

  it('zero amplitude in inverted mode: fills entire column', () => {
    const rects = calculateBarRects(0, 1, halfHeight, 0, 0, 'inverted');
    expect(rects).toHaveLength(2);
    // Top: y=0, height=40
    expect(rects[0]).toEqual({ x: 0, y: 0, width: 1, height: 40 });
    // Bottom: y=40, height=40
    expect(rects[1]).toEqual({ x: 0, y: 40, width: 1, height: 40 });
  });

  it('full-scale peaks in inverted mode: zero-height gaps', () => {
    const rects = calculateBarRects(0, 1, halfHeight, -1, 1, 'inverted');
    expect(rects).toHaveLength(2);
    // Top: height = 40 - 40 = 0
    expect(rects[0]).toEqual({ x: 0, y: 0, width: 1, height: 0 });
    // Bottom: y=40+40=80, height=40-40=0
    expect(rects[1]).toEqual({ x: 0, y: 80, width: 1, height: 0 });
  });

  it('zero amplitude in normal mode: zero-height rect at center', () => {
    const rects = calculateBarRects(5, 2, halfHeight, 0, 0, 'normal');
    expect(rects).toHaveLength(1);
    expect(rects[0]).toEqual({ x: 5, y: 40, width: 2, height: 0 });
  });

  it('asymmetric peaks: different min and max magnitudes', () => {
    // min = -0.25, max = 0.75
    const rects = calculateBarRects(0, 1, halfHeight, -0.25, 0.75, 'normal');
    expect(rects).toHaveLength(1);
    // max = |0.75 * 40| = 30, min = |-0.25 * 40| = 10
    // y = 40 - 30 = 10, height = 30 + 10 = 40
    expect(rects[0]).toEqual({ x: 0, y: 10, width: 1, height: 40 });
  });
});

describe('calculateFirstBarPosition', () => {
  it('returns 0 when canvas starts at 0', () => {
    expect(calculateFirstBarPosition(0, 1, 1)).toBe(0);
  });

  it('returns 0 when canvas starts at 0 with step > 1', () => {
    expect(calculateFirstBarPosition(0, 3, 5)).toBe(0);
  });

  it('aligns to bar grid when canvas starts mid-bar', () => {
    // step=5, canvas starts at 7 → first bar at 5 (could overlap into canvas)
    const result = calculateFirstBarPosition(7, 3, 5);
    // (7 - 3 + 5) / 5 = 9/5 = 1.8 → floor(1.8) = 1 → 1 * 5 = 5
    expect(result).toBe(5);
  });

  it('returns correct position for large canvas offset', () => {
    // step=10, canvas starts at 105
    const result = calculateFirstBarPosition(105, 4, 10);
    // (105 - 4 + 10) / 10 = 111/10 = 11.1 → floor = 11 → 110
    expect(result).toBe(110);
  });

  it('handles step=1 (no gap, barWidth=1)', () => {
    const result = calculateFirstBarPosition(50, 1, 1);
    expect(result).toBe(50);
  });

  it('returns 0 when bar from origin could extend into canvas start', () => {
    // step=10, canvas starts at 3, barWidth=5
    // (3 - 5 + 10) / 10 = 8/10 = 0.8 → floor = 0 → 0
    expect(calculateFirstBarPosition(3, 5, 10)).toBe(0);
  });
});

// Clip gain scales the DRAWN peak — peaks are never regenerated (#662).
describe('scalePeakByGain', () => {
  it('returns the same peak object at unity gain', () => {
    const peak = { min: -0.25, max: 0.5 };
    expect(scalePeakByGain(peak, 1)).toBe(peak);
  });

  it('scales min and max linearly', () => {
    expect(scalePeakByGain({ min: -0.25, max: 0.5 }, 2)).toEqual({ min: -0.5, max: 1 });
    expect(scalePeakByGain({ min: -0.5, max: 0.5 }, 0.5)).toEqual({ min: -0.25, max: 0.25 });
  });

  it('clamps to full scale so a boosted bar never leaves the channel', () => {
    expect(scalePeakByGain({ min: -0.5, max: 0.75 }, 7)).toEqual({ min: -1, max: 1 });
  });

  it('clamps one-sided peaks too (a bar whose min is positive, or max negative)', () => {
    // Zoomed in on a low-frequency swell, a whole bar sits above (or below)
    // the centre line. Both values must stay inside the channel.
    expect(scalePeakByGain({ min: 0.6, max: 0.9 }, 2)).toEqual({ min: 1, max: 1 });
    expect(scalePeakByGain({ min: -0.9, max: -0.6 }, 2)).toEqual({ min: -1, max: -1 });
    expect(scalePeakByGain({ min: 0.2, max: 0.4 }, 2)).toEqual({ min: 0.4, max: 0.8 });
  });

  it('draws silence at zero gain', () => {
    const silent = scalePeakByGain({ min: -0.5, max: 0.5 }, 0);
    // toBeCloseTo: min is -0, which draws identically to 0.
    expect(silent.min).toBeCloseTo(0);
    expect(silent.max).toBeCloseTo(0);
  });

  it('treats a negative (phase-inverting) gain by magnitude', () => {
    expect(scalePeakByGain({ min: -0.25, max: 0.5 }, -2)).toEqual({ min: -0.5, max: 1 });
  });

  it('falls back to unity for a non-finite gain', () => {
    const peak = { min: -0.25, max: 0.5 };
    expect(scalePeakByGain(peak, NaN)).toBe(peak);
    expect(scalePeakByGain(peak, Infinity)).toBe(peak);
  });
});

describe('barStep', () => {
  it('is the bar and its gap when they come to a whole number', () => {
    expect(barStep(1, 0)).toBe(1);
    expect(barStep(4, 2)).toBe(6);
  });

  it('rounds a fractional bar and gap up to a whole number of peaks (#819)', () => {
    expect(barStep(1.5, 0)).toBe(2);
    expect(barStep(1.25, 0)).toBe(2);
    expect(barStep(2.4, 0)).toBe(3);
    expect(barStep(2, 1.6)).toBe(4);
    expect(barStep(2.2, 0.8)).toBe(3);
  });

  it('is never below the bar for a gap of 0 or more, so bars never overlap', () => {
    for (let tenths = 1; tenths <= 100; tenths++) {
      expect(barStep(tenths / 10, 0)).toBeGreaterThanOrEqual(tenths / 10);
    }
  });

  it('is one peak when the bar and its gap come to less, or to no number', () => {
    expect(barStep(0, 0)).toBe(1);
    expect(barStep(2, -5)).toBe(1);
    expect(barStep(0.25, 0.25)).toBe(1);
    expect(barStep(0.2, 0.2)).toBe(1);
    expect(barStep(Number.NaN, 0)).toBe(1);
    expect(barStep(Number.POSITIVE_INFINITY, 0)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('calculateBarRects for a bar whose peaks share a sign (#819)', () => {
  const h2 = 50;

  it('draws a bar above the centre line where both peaks are positive', () => {
    expect(calculateBarRects(0, 1, h2, 0.2, 0.6, 'normal')).toEqual([
      { x: 0, y: 20, width: 1, height: 20 },
    ]);
  });

  it('draws a bar below the centre line where both peaks are negative', () => {
    expect(calculateBarRects(0, 1, h2, -0.6, -0.2, 'normal')).toEqual([
      { x: 0, y: 60, width: 1, height: 20 },
    ]);
  });

  it('leaves the gaps on both sides of such a bar in inverted mode', () => {
    expect(calculateBarRects(0, 1, h2, 0.2, 0.6, 'inverted')).toEqual([
      { x: 0, y: 0, width: 1, height: 20 },
      { x: 0, y: 40, width: 1, height: 60 },
    ]);
  });
});

describe('addBarToPath', () => {
  const rect = { x: 1, y: 2, width: 3, height: 4 };

  it('adds a rounded rectangle where the canvas has roundRect', () => {
    const ctx = { roundRect: vi.fn(), rect: vi.fn() };
    addBarToPath(ctx as unknown as CanvasRenderingContext2D, rect, 1.5);
    expect(ctx.roundRect).toHaveBeenCalledWith(1, 2, 3, 4, 1.5);
    expect(ctx.rect).not.toHaveBeenCalled();
  });

  it('adds a square rectangle where the canvas has no roundRect', () => {
    const ctx = { rect: vi.fn() };
    addBarToPath(ctx as unknown as CanvasRenderingContext2D, rect, 1.5);
    expect(ctx.rect).toHaveBeenCalledWith(1, 2, 3, 4);
  });
});
